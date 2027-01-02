package main

import (
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	readHeaderTimeout = 5 * time.Second
	// For the headers and the body, which is at most maxBodySize.
	readTimeout = 10 * time.Second
	// Starts when the headers are in, so it has to cover the body and the whole
	// run. The last part is for sending the response.
	writeTimeout = readTimeout + compileTimeout + runTimeout + removeTimeout + 30*time.Second
	// Longer than the two minutes Caddy keeps an unused connection to the
	// runner, so that Caddy is the side that closes it.
	idleTimeout = 3 * time.Minute

	defaultRunsPerMinute = 12
	defaultRunBurst      = 10

	// Bounds the memory of the rate limiter.
	maxRateClients = 10000
)

func newServer(address string, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              address,
		Handler:           handler,
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleTimeout,
	}
}

// rateLimiter lets each client make burst requests at once, and then one more
// every interval.
type rateLimiter struct {
	interval time.Duration
	burst    int

	mu sync.Mutex
	// The time at which a client has its whole burst back.
	full map[string]time.Time
}

func newRateLimiter(perMinute, burst int) *rateLimiter {
	return &rateLimiter{
		interval: time.Minute / time.Duration(perMinute),
		burst:    burst,
		full:     make(map[string]time.Time),
	}
}

// allow counts one request, or returns how long the client has to wait.
func (l *rateLimiter) allow(client string, now time.Time) (time.Duration, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()

	full, known := l.full[client]
	if full.Before(now) {
		full = now
	}

	if wait := full.Sub(now) - time.Duration(l.burst-1)*l.interval; wait > 0 {
		return wait, false
	}

	if !known && len(l.full) >= maxRateClients {
		l.evict(now)
	}
	l.full[client] = full.Add(l.interval)

	return 0, true
}

// evict forgets the clients that have their whole burst back. If there are
// none, it forgets any one client. Call it with l.mu held.
func (l *rateLimiter) evict(now time.Time) {
	for client, full := range l.full {
		if !full.After(now) {
			delete(l.full, client)
		}
	}

	for client := range l.full {
		if len(l.full) < maxRateClients {
			return
		}
		delete(l.full, client)
	}
}

// limit rejects the POST requests of a client that sends too many, before their
// body is read.
func (l *rateLimiter) limit(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			next(w, r)
			return
		}

		started := time.Now()
		wait, ok := l.allow(clientKey(r), started)
		if ok {
			next(w, r)
			return
		}

		logger := requestLogger(w)
		defer func() {
			elapsed := time.Since(started)
			metrics.record("rate_limited", elapsed)
			logger.Info("complete", "outcome", "rate_limited", "duration_ms", elapsed.Milliseconds())
		}()

		// Whole seconds, rounded up.
		seconds := strconv.FormatInt(int64((wait+time.Second-1)/time.Second), 10)
		w.Header().Set("Retry-After", seconds)
		writeJSON(w, http.StatusTooManyRequests, map[string]string{
			"error": "Too many runs from your address. Please try again in " + seconds + " s.",
		})
	}
}

// clientKey is what the rate limit counts by: an IPv4 address, or the /64 of an
// IPv6 address, because one user usually has all of it.
func clientKey(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}

	address, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}

	// A connection from this machine is the reverse proxy, which names the
	// client last. Anyone else could write anything into the header.
	if values := r.Header.Values("X-Forwarded-For"); address.IsLoopback() && len(values) > 0 {
		last := values[len(values)-1]
		last = strings.TrimSpace(last[strings.LastIndex(last, ",")+1:])
		if forwarded, err := netip.ParseAddr(last); err == nil {
			address = forwarded
		}
	}

	address = address.Unmap()
	if address.Is6() {
		prefix, _ := address.Prefix(64)
		return prefix.String()
	}

	return address.String()
}

// intFromEnv stops the runner on a value that isn't a number of at least min.
func intFromEnv(key string, fallback, min int) int {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}

	n, err := strconv.Atoi(value)
	if err != nil || n < min {
		log.Fatalf("%s must be a whole number, %d or more", key, min)
	}

	return n
}
