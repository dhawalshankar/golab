package main

import (
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"net/http"
	"os"
	"sync"
	"time"
)

// Keep user data out of both log fields and metric keys.
type runnerMetrics struct {
	mu       sync.Mutex
	outcomes map[string]uint64
	duration time.Duration
}

var metrics = &runnerMetrics{outcomes: make(map[string]uint64)}
var events = slog.New(slog.NewJSONHandler(os.Stderr, nil))

func (m *runnerMetrics) record(outcome string, elapsed time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.outcomes[outcome]++
	m.duration += elapsed
}

func (m *runnerMetrics) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	m.mu.Lock()
	counts := make(map[string]uint64, len(m.outcomes))
	for k, v := range m.outcomes {
		counts[k] = v
	}
	seconds := m.duration.Seconds()
	m.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"requests_by_outcome": counts, "duration_seconds_sum": seconds})
}

func requestLogger(w http.ResponseWriter) *slog.Logger {
	var id [16]byte
	rand.Read(id[:])
	key := hex.EncodeToString(id[:])
	w.Header().Set("X-Request-ID", key)
	return events.With("request_id", key)
}
