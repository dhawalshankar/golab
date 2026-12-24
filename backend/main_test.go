package main

import (
	"encoding/json"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func requestJSON(t *testing.T, handler http.HandlerFunc, method, path, body string, status int) map[string]any {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler(rec, req)

	if rec.Code != status {
		t.Fatalf("status = %d, want %d; body: %s", rec.Code, status, rec.Body)
	}
	if got := rec.Header().Get("Content-Type"); got != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", got)
	}
	var response map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatalf("invalid JSON response: %v", err)
	}
	return response
}

func TestHealth(t *testing.T) {
	got := requestJSON(t, health, http.MethodGet, "/health", "", http.StatusOK)
	if !maps.Equal(got, map[string]any{"status": "ok"}) {
		t.Errorf("unexpected health response: %v", got)
	}
	got = requestJSON(t, health, http.MethodPost, "/health", "", http.StatusMethodNotAllowed)
	if got["error"] != "Method not allowed" {
		t.Errorf("unexpected method error: %v", got)
	}
}

func TestRunValidation(t *testing.T) {
	// Even if validation regresses, never invoke the developer's Docker CLI.
	t.Setenv("PATH", t.TempDir())
	tooLong := strings.Repeat("x", 10*1024+1)
	largeBody := `{"code":"x","extra":"` + strings.Repeat("x", 32*1024) + `"}`
	for _, tc := range []struct {
		name, method, body string
		status             int
		message            string
	}{
		{"wrong method", "GET", "", 405, "Method not allowed"},
		{"malformed JSON", "POST", `{"code":`, 400, "Invalid request body"},
		{"empty code", "POST", `{"code":""}`, 400, "Code cannot be empty"},
		{"blank code", "POST", `{"code":" \t\n"}`, 400, "Code cannot be empty"},
		{"oversized code", "POST", `{"code":"` + tooLong + `"}`, 400, "Code too large. Maximum size is 10 KB."},
		{"oversized input", "POST", `{"code":"x","input":"` + tooLong + `"}`, 400, "Input too large. Maximum size is 10 KB."},
		{"oversized body", "POST", largeBody, 400, "Invalid request body"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := requestJSON(t, runCode, tc.method, "/run", tc.body, tc.status)
			if !maps.Equal(got, map[string]any{"error": tc.message}) {
				t.Errorf("got %v, want error %q", got, tc.message)
			}
		})
	}
}

func TestRunResponse(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the Docker stand-in uses /bin/sh")
	}
	bin := t.TempDir()
	// Compilation and cleanup succeed without output. Only the run receives stdin.
	const docker = `#!/bin/sh
if IFS= read -r line; then
    printf '%s\n' "$line"
fi
`
	if err := os.WriteFile(filepath.Join(bin, "docker"), []byte(docker), 0755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)

	for _, input := range []string{"", strings.Repeat("x", 10*1024-1) + "\n"} {
		body, err := json.Marshal(map[string]string{
			"code":  strings.Repeat("x", 10*1024),
			"input": input,
		})
		if err != nil {
			t.Fatal(err)
		}
		got := requestJSON(t, runCode, http.MethodPost, "/run", string(body), http.StatusOK)
		if got["stdout"] != input || got["stderr"] != "" || got["exitCode"] != float64(0) {
			t.Errorf("input size %d: stdout = %.80q, stderr = %q, exitCode = %v",
				len(input), got["stdout"], got["stderr"], got["exitCode"])
		}
		for _, field := range []string{"runtimeMs", "compileMs", "executionMs", "totalMs"} {
			if ms, ok := got[field].(float64); !ok || ms < 0 {
				t.Errorf("%s = %v, want non-negative milliseconds", field, got[field])
			}
		}
		if got["runtimeMs"] != got["executionMs"] {
			t.Errorf("runtimeMs = %v, executionMs = %v", got["runtimeMs"], got["executionMs"])
		}
	}
}
