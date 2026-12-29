package main

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestRunnerTelemetry(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses a shell stand-in for Docker")
	}
	oldEvents, oldMetrics := events, metrics
	t.Cleanup(func() { events, metrics = oldEvents, oldMetrics })
	var logs bytes.Buffer
	events = slog.New(slog.NewJSONHandler(&logs, nil))
	metrics = &runnerMetrics{outcomes: make(map[string]uint64)}
	dir := t.TempDir()
	const script = `#!/bin/sh
[ "$1" = rm ] && exit 0
echo PRIVATE_OUTPUT >&2
case "$*" in
 *golab-compile-*) exit "$COMPILE" ;;
 *) exit "$RUN" ;;
esac
`
	if err := os.WriteFile(filepath.Join(dir, "docker"), []byte(script), 0755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir)
	seen := map[string]bool{}
	for _, tc := range []struct{ outcome, compile, run string }{
		{"invalid", "0", "0"}, {"busy", "0", "0"}, {"compile_timeout", "124", "0"}, {"execution_timeout", "0", "124"},
		{"compile_error", "1", "0"}, {"execution_error", "0", "1"}, {"success", "0", "0"},
	} {
		logs.Reset()
		t.Setenv("COMPILE", tc.compile)
		t.Setenv("RUN", tc.run)
		body := `{"code":"PRIVATE_SOURCE","input":"PRIVATE_STDIN"}`
		if tc.outcome == "invalid" {
			body = "PRIVATE_BAD_JSON"
		}
		req := httptest.NewRequest("POST", "/run?PRIVATE_QUERY", strings.NewReader(body))
		req.Header.Set("X-Request-ID", "PRIVATE_HEADER")
		w := httptest.NewRecorder()
		if tc.outcome == "busy" {
			runLock.Lock()
		}
		runCode(w, req)
		if tc.outcome == "busy" {
			runLock.Unlock()
		}
		id := w.Header().Get("X-Request-ID")
		if id == "" || seen[id] || strings.Contains(logs.String(), "PRIVATE") {
			t.Fatal("missing or reused id, or leaked data")
		}
		seen[id] = true
		stages := map[string]bool{}
		for _, line := range bytes.Split(bytes.TrimSpace(logs.Bytes()), []byte("\n")) {
			var event struct {
				RequestID    string `json:"request_id"`
				Msg, Outcome string
			}
			if err := json.Unmarshal(line, &event); err != nil || event.RequestID != id {
				t.Fatalf("invalid event: %s", line)
			}
			stages[event.Msg] = true
			if event.Msg == "complete" && event.Outcome != tc.outcome {
				t.Fatalf("unexpected result: %s", line)
			}
		}
		if !stages["validation"] || !stages["complete"] || (tc.outcome == "success" && !(stages["compile_finished"] && stages["execution_finished"] && stages["cleanup"])) {
			t.Fatal(stages)
		}
	}
	w := httptest.NewRecorder()
	metrics.ServeHTTP(w, httptest.NewRequest("GET", "/metrics", nil))
	var snapshot struct {
		Counts   map[string]int `json:"requests_by_outcome"`
		Duration float64        `json:"duration_seconds_sum"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &snapshot); err != nil || snapshot.Duration <= 0 || len(snapshot.Counts) != len(seen) || strings.Contains(w.Body.String(), "PRIVATE") {
		t.Fatal(w.Body.String())
	}
	for _, k := range []string{"busy", "compile_timeout", "execution_timeout", "success"} {
		if snapshot.Counts[k] != 1 {
			t.Fatal(snapshot)
		}
	}
}
