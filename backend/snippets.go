package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Opt-in shared snippets: one JSON file per snippet. Code and stdin are only
// stored by POST /snippets. Output is never stored.
const (
	snippetTTL        = 30 * 24 * time.Hour
	maxSnippets       = 1000
	defaultSnippetDir = "data/snippets"
)

// IDs become file names, so nothing else may reach the filesystem.
var snippetID = regexp.MustCompile(`^[0-9a-f]{32}$`)

type snippet struct {
	Code  string `json:"code"`
	Input string `json:"input"`
}

type storedSnippet struct {
	snippet
	DeleteKeyHash string `json:"deleteKeyHash"`
}

// A file's modification time is the snippet's creation time.
type snippetStore struct {
	dir string
	max int
	mu  sync.Mutex // Makes the count check and the write one step.
}

func (s *snippetStore) register(mux *http.ServeMux) {
	mux.HandleFunc("POST /snippets", s.create)
	mux.HandleFunc("GET /snippets/{id}", s.read)
	mux.HandleFunc("DELETE /snippets/{id}", s.remove)
}

// sweep removes expired files and returns the number of snippets left.
// Call it with s.mu held.
func (s *snippetStore) sweep() (int, error) {
	entries, err := os.ReadDir(s.dir)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}

	count := 0
	for _, entry := range entries {
		id, isSnippet := strings.CutSuffix(entry.Name(), ".json")
		isSnippet = isSnippet && snippetID.MatchString(id)
		// Temporary files are left behind only if a write was interrupted.
		if !isSnippet && !strings.HasPrefix(entry.Name(), ".tmp-") {
			continue
		}

		info, err := entry.Info()
		if err != nil {
			continue // Deleted since ReadDir.
		}
		if time.Since(info.ModTime()) >= snippetTTL {
			if err := os.Remove(filepath.Join(s.dir, entry.Name())); err == nil {
				continue
			}
		}
		if isSnippet {
			count++
		}
	}

	return count, nil
}

func (s *snippetStore) cleanup() {
	s.mu.Lock()
	defer s.mu.Unlock()

	if _, err := s.sweep(); err != nil {
		log.Printf("snippet cleanup: %v", err)
	}
}

// write replaces nothing until the whole file is safely on disk.
func (s *snippetStore) write(id string, data []byte) error {
	file, err := os.CreateTemp(s.dir, ".tmp-*") // Created with mode 0600.
	if err != nil {
		return err
	}
	defer os.Remove(file.Name()) // No-op after a successful rename.
	defer file.Close()

	if _, err := file.Write(data); err != nil {
		return err
	}
	if err := file.Sync(); err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}

	return os.Rename(file.Name(), filepath.Join(s.dir, id+".json"))
}

// load returns fs.ErrNotExist for invalid, missing and expired IDs.
func (s *snippetStore) load(id string) (storedSnippet, time.Time, error) {
	var stored storedSnippet

	if !snippetID.MatchString(id) {
		return stored, time.Time{}, fs.ErrNotExist
	}

	path := filepath.Join(s.dir, id+".json")

	info, err := os.Stat(path)
	if err != nil {
		return stored, time.Time{}, err
	}

	expires := info.ModTime().Add(snippetTTL)
	if !time.Now().Before(expires) {
		_ = os.Remove(path)
		return stored, time.Time{}, fs.ErrNotExist
	}

	data, err := os.ReadFile(path)
	if err != nil {
		return stored, time.Time{}, err
	}

	return stored, expires, json.Unmarshal(data, &stored)
}

func randomHex() string {
	var b [16]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func hashKey(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:])
}

func snippetError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func snippetLoadError(w http.ResponseWriter, err error) {
	if errors.Is(err, fs.ErrNotExist) {
		snippetError(w, http.StatusNotFound, "Snippet not found or expired")
		return
	}
	log.Printf("snippet read: %v", err)
	snippetError(w, http.StatusInternalServerError, "Could not read snippet")
}

// POST /snippets
func (s *snippetStore) create(w http.ResponseWriter, r *http.Request) {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize))
	decoder.DisallowUnknownFields()

	var req snippet
	if err := decoder.Decode(&req); err != nil {
		snippetError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if _, err := decoder.Token(); err != io.EOF {
		snippetError(w, http.StatusBadRequest, "Invalid request body")
		return
	}

	if strings.TrimSpace(req.Code) == "" {
		snippetError(w, http.StatusBadRequest, "Code cannot be empty")
		return
	}
	if len(req.Code) > maxCodeSize {
		snippetError(w, http.StatusBadRequest, "Code too large. Maximum size is 10 KB.")
		return
	}
	if len(req.Input) > maxInputSize {
		snippetError(w, http.StatusBadRequest, "Input too large. Maximum size is 10 KB.")
		return
	}

	id, key := randomHex(), randomHex()

	data, err := json.Marshal(storedSnippet{snippet: req, DeleteKeyHash: hashKey(key)})
	if err != nil {
		snippetError(w, http.StatusInternalServerError, "Could not save snippet")
		return
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	err = os.MkdirAll(s.dir, 0700)
	count := 0
	if err == nil {
		count, err = s.sweep()
	}
	if err == nil && count >= s.max {
		snippetError(w, http.StatusInsufficientStorage, "Snippet storage is full. Please try again later.")
		return
	}
	if err == nil {
		err = s.write(id, data)
	}
	if err != nil {
		log.Printf("snippet write: %v", err)
		snippetError(w, http.StatusInternalServerError, "Could not save snippet")
		return
	}

	writeJSON(w, http.StatusCreated, map[string]string{
		"id":        id,
		"deleteKey": key,
		"expiresAt": time.Now().Add(snippetTTL).UTC().Format(time.RFC3339),
	})
}

// GET /snippets/{id}
func (s *snippetStore) read(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")

	stored, expires, err := s.load(r.PathValue("id"))
	if err != nil {
		snippetLoadError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{
		"code":      stored.Code,
		"input":     stored.Input,
		"expiresAt": expires.UTC().Format(time.RFC3339),
	})
}

// DELETE /snippets/{id} with the key in X-Delete-Key.
func (s *snippetStore) remove(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")

	stored, _, err := s.load(id)
	if err != nil {
		snippetLoadError(w, err)
		return
	}

	given := hashKey(r.Header.Get("X-Delete-Key"))
	if subtle.ConstantTimeCompare([]byte(given), []byte(stored.DeleteKeyHash)) != 1 {
		snippetError(w, http.StatusForbidden, "Wrong delete key")
		return
	}

	if err := os.Remove(filepath.Join(s.dir, id+".json")); err != nil {
		snippetLoadError(w, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
