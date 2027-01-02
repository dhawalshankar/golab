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
	largeBody := `{"code":"x","extra":"` + strings.Repeat("x", maxBodySize) + `"}`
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
		if got["stdoutTruncated"] != false || got["stderrTruncated"] != false {
			t.Errorf("expected untruncated flags false, got stdoutTruncated=%v stderrTruncated=%v",
				got["stdoutTruncated"], got["stderrTruncated"])
		}
	}
}

func TestRunResponseTruncation(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the Docker stand-in uses /bin/sh")
	}

	// Build >1 MiB (maxOutputSize = 1048576) using pure POSIX sh without external binaries.
	const emitOverLimit = `s="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
i=0
while [ "$i" -lt 15 ]; do
  s="$s$s"
  i=$((i + 1))
done`

	cases := []struct {
		name           string
		script         string
		wantStdoutLen  int
		wantStderrLen  int
		wantStdoutTrun bool
		wantStderrTrun bool
		wantExitCode   float64
	}{
		{
			name: "within limit",
			script: `#!/bin/sh
case "$*" in
  *golab-compile-*) exit 0 ;;
  *golab-run-*)
    printf 'ok-out'
    printf 'ok-err' >&2
    ;;
esac
`,
			wantStdoutLen:  6,
			wantStderrLen:  6,
			wantStdoutTrun: false,
			wantStderrTrun: false,
			wantExitCode:   0,
		},
		{
			name: "stdout truncated",
			script: "#!/bin/sh\n" + emitOverLimit + `
case "$*" in
  *golab-compile-*) exit 0 ;;
  *golab-run-*)
    printf '%sextra' "$s"
    printf 'err' >&2
    ;;
esac
`,
			wantStdoutLen:  maxOutputSize,
			wantStderrLen:  3,
			wantStdoutTrun: true,
			wantStderrTrun: false,
			wantExitCode:   0,
		},
		{
			name: "stderr truncated",
			script: "#!/bin/sh\n" + emitOverLimit + `
case "$*" in
  *golab-compile-*) exit 0 ;;
  *golab-run-*)
    printf 'out'
    printf '%sextra' "$s" >&2
    ;;
esac
`,
			wantStdoutLen:  3,
			wantStderrLen:  maxOutputSize,
			wantStdoutTrun: false,
			wantStderrTrun: true,
			wantExitCode:   0,
		},
		{
			name: "compile stderr truncated",
			script: "#!/bin/sh\n" + emitOverLimit + `
case "$*" in
  *golab-compile-*)
    printf '%sextra' "$s" >&2
    exit 2
    ;;
esac
`,
			wantStdoutLen:  0,
			wantStderrLen:  maxOutputSize,
			wantStdoutTrun: false,
			wantStderrTrun: true,
			wantExitCode:   2,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			bin := t.TempDir()
			if err := os.WriteFile(filepath.Join(bin, "docker"), []byte(tc.script), 0755); err != nil {
				t.Fatal(err)
			}
			t.Setenv("PATH", bin)

			got := requestJSON(t, runCode, http.MethodPost, "/run", `{"code":"package main"}`, http.StatusOK)
			if got["exitCode"] != tc.wantExitCode {
				t.Fatalf("exitCode = %v, want %v", got["exitCode"], tc.wantExitCode)
			}
			if got["stdoutTruncated"] != tc.wantStdoutTrun {
				t.Errorf("stdoutTruncated = %v, want %v", got["stdoutTruncated"], tc.wantStdoutTrun)
			}
			if got["stderrTruncated"] != tc.wantStderrTrun {
				t.Errorf("stderrTruncated = %v, want %v", got["stderrTruncated"], tc.wantStderrTrun)
			}
			if stdoutStr, ok := got["stdout"].(string); !ok || len(stdoutStr) != tc.wantStdoutLen {
				t.Errorf("len(stdout) = %d, want %d", len(stdoutStr), tc.wantStdoutLen)
			}
			if stderrStr, ok := got["stderr"].(string); !ok || len(stderrStr) != tc.wantStderrLen {
				t.Errorf("len(stderr) = %d, want %d", len(stderrStr), tc.wantStderrLen)
			}
		})
	}
}
