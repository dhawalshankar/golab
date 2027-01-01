package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func newSnippetAPI(t *testing.T, max int) (*snippetStore, http.Handler) {
	t.Helper()
	store := &snippetStore{dir: filepath.Join(t.TempDir(), "snippets"), max: max}
	mux := http.NewServeMux()
	store.register(mux)
	return store, enableCORS(mux)
}

func callSnippets(h http.Handler, method, path, body, key string) (int, map[string]string) {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if key != "" {
		req.Header.Set("X-Delete-Key", key)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var got map[string]string
	_ = json.Unmarshal(rec.Body.Bytes(), &got)
	return rec.Code, got
}

func createSnippet(t *testing.T, h http.Handler) map[string]string {
	t.Helper()
	status, got := callSnippets(h, "POST", "/snippets", `{"code":"package main\n","input":" Ada\n"}`, "")
	if status != http.StatusCreated {
		t.Fatalf("create: status = %d, body = %v", status, got)
	}
	return got
}

func age(t *testing.T, path string, by time.Duration) {
	t.Helper()
	then := time.Now().Add(-by)
	if err := os.Chtimes(path, then, then); err != nil {
		t.Fatal(err)
	}
}

func TestSnippetRoundTripAndDelete(t *testing.T) {
	store, h := newSnippetAPI(t, 10)
	created := createSnippet(t, h)
	id, key := created["id"], created["deleteKey"]
	path := "/snippets/" + id

	status, got := callSnippets(h, "GET", path, "", "")
	if status != 200 || got["code"] != "package main\n" || got["input"] != " Ada\n" {
		t.Fatalf("read: status = %d, body = %v", status, got)
	}
	if _, leaked := got["deleteKeyHash"]; leaked {
		t.Error("read leaked the delete key hash")
	}

	file := filepath.Join(store.dir, id+".json")
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), key) {
		t.Error("delete key stored in plaintext")
	}
	if info, err := os.Stat(file); err != nil || info.Mode().Perm() != 0600 {
		t.Errorf("file mode: %v, %v", info.Mode(), err)
	}

	for _, wrong := range []string{"", "nope", strings.Repeat("0", 32)} {
		if status, _ := callSnippets(h, "DELETE", path, "", wrong); status != 403 {
			t.Errorf("delete with key %q: status = %d, want 403", wrong, status)
		}
	}
	if status, _ := callSnippets(h, "GET", path, "", ""); status != 200 {
		t.Fatalf("snippet gone after wrong keys: %d", status)
	}
	if status, _ := callSnippets(h, "DELETE", path, "", key); status != 204 {
		t.Fatalf("delete: status = %d", status)
	}
	for _, method := range []string{"GET", "DELETE"} {
		if status, _ := callSnippets(h, method, path, "", key); status != 404 {
			t.Errorf("%s after delete: status = %d, want 404", method, status)
		}
	}
}

func TestSnippetRejectsBadRequests(t *testing.T) {
	store, h := newSnippetAPI(t, 10)
	long := strings.Repeat("x", maxCodeSize+1)
	for name, body := range map[string]string{
		"malformed":      `{"code":`,
		"blank code":     `{"code":" \n"}`,
		"large code":     `{"code":"` + long + `"}`,
		"large input":    `{"code":"x","input":"` + long + `"}`,
		"large body":     `{"code":"x"` + strings.Repeat(" ", maxBodySize) + `}`,
		"large trailer":  `{"code":"x"}` + strings.Repeat(" ", maxBodySize),
		"output field":   `{"code":"x","stdout":"secret"}`,
		"wrong type":     `{"code":1}`,
		"trailing value": `{"code":"x"}{}`,
	} {
		if status, got := callSnippets(h, "POST", "/snippets", body, ""); status != 400 {
			t.Errorf("%s: status = %d, body = %v", name, status, got)
		}
	}
	if _, err := os.Stat(store.dir); !os.IsNotExist(err) {
		t.Errorf("a rejected request touched the data directory: %v", err)
	}

	exact := strings.Repeat("x", maxCodeSize)
	if status, got := callSnippets(h, "POST", "/snippets", `{"code":"`+exact+`","input":"`+exact+`"}`, ""); status != 201 {
		t.Errorf("at the limit: status = %d, body = %v", status, got)
	}
}

func TestSnippetIDValidation(t *testing.T) {
	store, h := newSnippetAPI(t, 10)
	createSnippet(t, h)
	// A readable file just outside the data directory must stay unreachable.
	outside := filepath.Join(filepath.Dir(store.dir), "secret.json")
	if err := os.WriteFile(outside, []byte(`{"code":"secret"}`), 0600); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"..%2Fsecret", "%2E%2E%2Fsecret", "..", strings.Repeat("A", 32), "short"} {
		status, got := callSnippets(h, "GET", "/snippets/"+id, "", "")
		if status == 200 || got["code"] != "" {
			t.Errorf("id %q: status = %d, body = %v", id, status, got)
		}
	}
}

func TestSnippetExpiryAndCap(t *testing.T) {
	store, h := newSnippetAPI(t, 2)
	first := createSnippet(t, h)["id"]
	second := createSnippet(t, h)["id"]

	if status, _ := callSnippets(h, "POST", "/snippets", `{"code":"x"}`, ""); status != 507 {
		t.Fatalf("over the cap: status = %d, want 507", status)
	}

	age(t, filepath.Join(store.dir, first+".json"), snippetTTL-time.Minute)
	if status, _ := callSnippets(h, "GET", "/snippets/"+first, "", ""); status != 200 {
		t.Errorf("before expiry: status = %d", status)
	}
	age(t, filepath.Join(store.dir, first+".json"), snippetTTL+time.Minute)
	if status, _ := callSnippets(h, "GET", "/snippets/"+first, "", ""); status != 404 {
		t.Errorf("after expiry: status = %d, want 404", status)
	}

	// Expired snippets and abandoned temporary files make room; other files stay.
	age(t, filepath.Join(store.dir, second+".json"), snippetTTL+time.Minute)
	for _, name := range []string{".tmp-old", "README"} {
		path := filepath.Join(store.dir, name)
		if err := os.WriteFile(path, nil, 0600); err != nil {
			t.Fatal(err)
		}
		age(t, path, snippetTTL+time.Minute)
	}
	store.cleanup()
	entries, err := os.ReadDir(store.dir)
	if err != nil || len(entries) != 1 || entries[0].Name() != "README" {
		t.Errorf("after cleanup: %v, %v", entries, err)
	}
	createSnippet(t, h)
}

func TestSnippetCapUnderConcurrency(t *testing.T) {
	store, h := newSnippetAPI(t, 5)
	var wg sync.WaitGroup
	for range 40 {
		wg.Go(func() { callSnippets(h, "POST", "/snippets", `{"code":"x"}`, "") })
	}
	wg.Wait()
	entries, err := os.ReadDir(store.dir)
	if err != nil || len(entries) != 5 {
		t.Errorf("%d files, want 5 (%v)", len(entries), err)
	}
}

func TestSnippetCORSPreflight(t *testing.T) {
	_, h := newSnippetAPI(t, 1)
	req := httptest.NewRequest("OPTIONS", "/snippets/x", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 204 ||
		!strings.Contains(rec.Header().Get("Access-Control-Allow-Methods"), "DELETE") ||
		!strings.Contains(rec.Header().Get("Access-Control-Allow-Headers"), "X-Delete-Key") {
		t.Errorf("preflight: %d %v", rec.Code, rec.Header())
	}
}
