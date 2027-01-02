package main

import (
	"bufio"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

// startRunner serves runCode with the server of main, but a shorter read time,
// and a docker that takes delay for each call.
func startRunner(t *testing.T, read time.Duration, delay string) string {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the Docker stand-in uses /bin/sh")
	}
	bin := t.TempDir()
	script := "#!/bin/sh\n/bin/sleep " + delay + "\n"
	if err := os.WriteFile(filepath.Join(bin, "docker"), []byte(script), 0755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)

	server := httptest.NewUnstartedServer(nil)
	server.Config = newServer("", http.HandlerFunc(runCode))
	server.Config.ReadHeaderTimeout = read
	server.Config.ReadTimeout = read
	server.Start()
	t.Cleanup(server.Close)
	return server.URL
}

func dial(t *testing.T, url, sent string) net.Conn {
	t.Helper()
	conn, err := net.Dial("tcp", strings.TrimPrefix(url, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	conn.SetDeadline(time.Now().Add(10 * time.Second))
	if _, err := io.WriteString(conn, sent); err != nil {
		t.Fatal(err)
	}
	return conn
}

func post(t *testing.T, url string) *http.Response {
	t.Helper()
	res, err := http.Post(url+"/run", "application/json", strings.NewReader(`{"code":"x"}`))
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res
}

func TestIncompleteRequestLeavesRunnerFree(t *testing.T) {
	url := startRunner(t, time.Second, "0")

	// The JSON is whole, but the body is shorter than announced.
	slow := dial(t, url, "POST /run HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\n"+`{"code":"x"}`)

	if res := post(t, url); res.StatusCode != http.StatusOK {
		t.Errorf("status of a run beside the incomplete request = %d", res.StatusCode)
	}

	res, err := http.ReadResponse(bufio.NewReader(slow), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusRequestTimeout {
		t.Errorf("status of the incomplete request = %d, want 408", res.StatusCode)
	}
}

func TestIncompleteHeadersAreDropped(t *testing.T) {
	url := startRunner(t, 100*time.Millisecond, "0")
	conn := dial(t, url, "POST /run HTTP/1.1\r\nHost: x\r\n")
	if _, err := io.ReadAll(conn); err != nil {
		t.Errorf("the server kept the connection: %v", err)
	}
}

// The read timeout is for the request only. It must not end a run.
func TestRunOutlastsReadTimeout(t *testing.T) {
	url := startRunner(t, 200*time.Millisecond, "0.3")
	if res := post(t, url); res.StatusCode != http.StatusOK {
		t.Errorf("status = %d, want 200", res.StatusCode)
	}
}

func TestServerTimeouts(t *testing.T) {
	s := newServer("", nil)
	if s.ReadHeaderTimeout <= 0 || s.ReadTimeout <= 0 || s.IdleTimeout <= 0 {
		t.Errorf("a timeout is not set: %+v", s)
	}
	if longest := s.ReadTimeout + compileTimeout + runTimeout + removeTimeout; s.WriteTimeout <= longest {
		t.Errorf("WriteTimeout = %v, which can cut off a run of %v", s.WriteTimeout, longest)
	}
}

func TestBusyAndRateLimitedDiffer(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	handler := newRateLimiter(1, 2).limit(runCode)
	send := func(body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		handler(w, httptest.NewRequest("POST", "/run", strings.NewReader(body)))
		return w
	}

	runLock.Lock()
	defer runLock.Unlock()

	// A bad request is rejected as such: it never asks for the execution slot.
	if w := send(`{"code":""}`); w.Code != http.StatusBadRequest {
		t.Errorf("invalid request while busy: status = %d", w.Code)
	}

	busy := send(`{"code":"x"}`)
	if busy.Code != http.StatusServiceUnavailable || busy.Header().Get("Retry-After") != "1" ||
		!strings.Contains(busy.Body.String(), "Runner is busy") {
		t.Errorf("busy: %d %v %s", busy.Code, busy.Header(), busy.Body)
	}

	limited := send(`{"code":"x"}`)
	seconds, err := strconv.Atoi(limited.Header().Get("Retry-After"))
	if limited.Code != http.StatusTooManyRequests || err != nil || seconds < 1 || seconds > 60 ||
		!strings.Contains(limited.Body.String(), "Too many runs") {
		t.Errorf("rate limited: %d %v %s", limited.Code, limited.Header(), limited.Body)
	}

	// Only POST counts.
	w := httptest.NewRecorder()
	handler(w, httptest.NewRequest("GET", "/run", nil))
	if w.Code != http.StatusMethodNotAllowed {
		t.Errorf("GET: status = %d", w.Code)
	}
}

func TestRateLimiter(t *testing.T) {
	l := newRateLimiter(12, 3)
	now := time.Now()
	try := func(client string, after time.Duration, want bool) {
		t.Helper()
		if _, ok := l.allow(client, now.Add(after)); ok != want {
			t.Errorf("%s after %v: allowed = %v, want %v", client, after, ok, want)
		}
	}

	for range 3 {
		try("a", 0, true)
	}
	try("a", 0, false)
	try("b", 0, true)
	try("a", 4*time.Second, false)
	try("a", 5*time.Second, true)
	try("a", 5*time.Second, false)

	for i := range 2 * maxRateClients {
		l.allow(strconv.Itoa(i), now)
	}
	if len(l.full) > maxRateClients {
		t.Errorf("%d clients kept, want at most %d", len(l.full), maxRateClients)
	}
}

func TestClientKey(t *testing.T) {
	for _, tc := range []struct {
		remote    string
		forwarded []string
		want      string
	}{
		{"203.0.113.7:5000", nil, "203.0.113.7"},
		// Not from a proxy on this machine, so the header is not believed.
		{"203.0.113.7:5000", []string{"198.51.100.1"}, "203.0.113.7"},
		{"127.0.0.1:5000", []string{"198.51.100.1"}, "198.51.100.1"},
		{"[::1]:5000", []string{"10.0.0.1, 198.51.100.1"}, "198.51.100.1"},
		{"127.0.0.1:5000", []string{"10.0.0.1", "198.51.100.1"}, "198.51.100.1"},
		{"127.0.0.1:5000", []string{"nonsense"}, "127.0.0.1"},
		{"127.0.0.1:5000", nil, "127.0.0.1"},
		{"[2001:db8:1:2:aaaa::1]:5000", nil, "2001:db8:1:2::/64"},
		{"[::ffff:203.0.113.7]:5000", nil, "203.0.113.7"},
	} {
		r := httptest.NewRequest("POST", "/run", nil)
		r.RemoteAddr = tc.remote
		for _, value := range tc.forwarded {
			r.Header.Add("X-Forwarded-For", value)
		}
		if got := clientKey(r); got != tc.want {
			t.Errorf("clientKey(%s, %q) = %q, want %q", tc.remote, tc.forwarded, got, tc.want)
		}
	}
}
