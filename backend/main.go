package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	maxCodeSize   = 10 * 1024       // 10 KB
	maxInputSize  = 10 * 1024       // 10 KB
	maxOutputSize = 1 * 1024 * 1024 // 1 MB

	// Enough for the largest files and stdin: JSON takes two bytes for a line
	// break, a tab, a quote and a backslash. The rest is for the names.
	maxBodySize = 2*(maxFilesSize+maxInputSize) + 4*1024 // 88 KB

	compileTimeout = 90 * time.Second
	runTimeout     = 5 * time.Second

	// For one docker command that removes a container.
	removeTimeout = 10 * time.Second

	defaultCompilerImage = "golab-compiler:latest"
	defaultRuntimeImage  = "golab-runtime:latest"
)

// Keep the MVP single-job for the small EC2 instance.
var runLock sync.Mutex

// RunRequest has either Code, for a single main.go, or Files.
type RunRequest struct {
	Code  string       `json:"code"`
	Files []SourceFile `json:"files"`
	Input string       `json:"input"`
}

type RunResponse struct {
	Stdout          string `json:"stdout"`
	Stderr          string `json:"stderr"`
	StdoutTruncated bool   `json:"stdoutTruncated"`
	StderrTruncated bool   `json:"stderrTruncated"`
	ExitCode        int    `json:"exitCode"`
	Runtime         int64  `json:"runtimeMs"` // Backward-compatible field for the frontend.
	CompileMs       int64  `json:"compileMs"`
	ExecutionMs     int64  `json:"executionMs"`
	TotalMs         int64  `json:"totalMs"`
}

type LimitedBuffer struct {
	Buffer    bytes.Buffer
	Limit     int
	Truncated bool
}

func (b *LimitedBuffer) Write(p []byte) (int, error) {
	remaining := b.Limit - b.Buffer.Len()

	if remaining <= 0 {
		b.Truncated = true
		return len(p), nil
	}

	if len(p) > remaining {
		_, _ = b.Buffer.Write(p[:remaining])
		b.Truncated = true
		return len(p), nil
	}

	_, _ = b.Buffer.Write(p)

	return len(p), nil
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)

	if err := json.NewEncoder(w).Encode(data); err != nil {
		log.Printf("JSON encode error: %v", err)
	}
}

func enableCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		frontendURL := os.Getenv("FRONTEND_URL")

		if frontendURL == "" {
			frontendURL = "http://localhost:3000"
		}

		w.Header().Set("Access-Control-Allow-Origin", frontendURL)
		w.Header().Set(
			"Access-Control-Allow-Methods",
			"GET, POST, DELETE, OPTIONS",
		)
		w.Header().Set(
			"Access-Control-Allow-Headers",
			"Content-Type, X-Delete-Key",
		)

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		next.ServeHTTP(w, r)
	})
}

func health(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{
			"error": "Method not allowed",
		})
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{
		"status": "ok",
	})
}

func getenv(key, fallback string) string {
	value := os.Getenv(key)

	if value == "" {
		return fallback
	}

	return value
}

// removeContainer removes the container if it exists, and says if it did.
// It has its own time limit, because the request may be gone already.
func removeContainer(name string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), removeTimeout)
	defer cancel()

	// docker prints the name of a container it removed, and nothing for one
	// that doesn't exist.
	out, err := exec.CommandContext(ctx, "docker", "rm", "-f", name).Output()

	return err == nil && strings.TrimSpace(string(out)) == name
}

// removeCancelled removes the container of a cancelled run. Stopping the docker
// command doesn't stop its container. If that happens while docker is still
// creating it, the container only shows up a moment later, so look again for a
// while.
func removeCancelled(name string) {
	for deadline := time.Now().Add(time.Second); ; {
		if removeContainer(name) || time.Now().After(deadline) {
			return
		}

		time.Sleep(100 * time.Millisecond)
	}
}

// ---------------------------------------------------------
// Compile inside Docker compiler container
// ---------------------------------------------------------

func compileInDocker(
	parent context.Context,
	dir string,
	image string,
	files []SourceFile,
) (string, bool, int, int64, error) {

	ctx, cancel := context.WithTimeout(
		parent,
		compileTimeout,
	)
	defer cancel()

	containerName := "golab-compile-" + filepath.Base(dir)

	args := []string{
		"run",
		"--rm",
		"--init",

		// No network.
		"--network", "none",

		// Compiler resource limits.
		"--memory", "512m",
		"--memory-swap", "512m",
		"--cpus", "1.0",
		"--pids-limit", "128",

		// Drop capabilities.
		"--cap-drop", "ALL",

		// Prevent privilege escalation.
		"--security-opt", "no-new-privileges:true",

		// Read-only root filesystem.
		"--read-only",

		// Writable temporary storage.
		"--tmpfs",
		"/tmp:rw,nosuid,nodev,size=256m",

		// Non-root user.
		"--user", "10001:10001",

		// Persistent Go build cache across submissions.
		"--mount",
		"type=volume,source=golab-go-cache,target=/gocache",
		"--env",
		"GOCACHE=/gocache",

		"--name",
		containerName,

		// Temporary submission workspace.
		"--mount",
		"type=bind,source=" + dir + ",target=/workspace",

		"--workdir",
		"/workspace",

		image,

		"go",
		"build",
		"-trimpath",
		"-o",
		"/workspace/program",
	}

	for _, file := range files {
		args = append(args, "/workspace/"+file.Name)
	}

	cmd := exec.CommandContext(
		ctx,
		"docker",
		args...,
	)

	var stdout LimitedBuffer
	var stderr LimitedBuffer

	stdout.Limit = maxOutputSize
	stderr.Limit = maxOutputSize

	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	start := time.Now()

	err := cmd.Run()

	runtimeMs := time.Since(start).Milliseconds()

	if parent.Err() != nil {
		log.Printf(
			"Compilation cancelled. Removing %s",
			containerName,
		)

		removeCancelled(containerName)

		return "", false, 1, runtimeMs, parent.Err()
	}

	if ctx.Err() == context.DeadlineExceeded {

		removeContainer(containerName)

		return "", false, 124, runtimeMs, ctx.Err()
	}

	exitCode := 0

	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		} else {
			exitCode = 1
		}
	}

	compileOutput := stderr.Buffer.String()
	compileTruncated := stderr.Truncated

	if compileOutput == "" {
		compileOutput = stdout.Buffer.String()
		compileTruncated = stdout.Truncated
	}

	return compileOutput, compileTruncated, exitCode, runtimeMs, err
}

type dockerRunResult struct {
	stdout          string
	stderr          string
	stdoutTruncated bool
	stderrTruncated bool
	exitCode        int
	runtimeMs       int64
}

// ---------------------------------------------------------
// Execute inside tiny runtime container
// ---------------------------------------------------------

func runInDocker(
	parent context.Context,
	dir string,
	image string,
	input string,
) (dockerRunResult, error) {

	containerName := "golab-run-" + filepath.Base(dir)

	args := []string{
		"run",
		"-i",
		"--init",

		// No network access.
		"--network", "none",

		// Runtime limits.
		"--memory", "128m",
		"--memory-swap", "128m",
		"--cpus", "0.5",
		"--pids-limit", "32",

		// Security restrictions.
		"--cap-drop", "ALL",
		"--security-opt", "no-new-privileges:true",

		// Read-only root filesystem.
		"--read-only",

		// Writable temporary filesystem.
		"--tmpfs",
		"/tmp:rw,noexec,nosuid,nodev,size=32m",

		// File limits.
		"--ulimit",
		"nofile=64:64",

		"--ulimit",
		"fsize=1048576:1048576",

		"--ulimit",
		"core=0",

		// Non-root.
		"--user", "10001:10001",

		"--name",
		containerName,

		// Read-only access to compiled binary.
		"--mount",
		"type=bind,source=" + dir + ",target=/workspace,readonly",

		"--workdir",
		"/workspace",

		image,

		"/workspace/program",
	}

	ctx, cancel := context.WithTimeout(
		parent,
		runTimeout,
	)
	defer cancel()

	cmd := exec.CommandContext(
		ctx,
		"docker",
		args...,
	)

	// IMPORTANT:
	// Attached mode means program receives stdin directly.
	cmd.Stdin = strings.NewReader(input)

	var stdout LimitedBuffer
	var stderr LimitedBuffer

	stdout.Limit = maxOutputSize
	stderr.Limit = maxOutputSize

	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	start := time.Now()

	err := cmd.Run()

	runtimeMs := time.Since(start).Milliseconds()

	// ---------------------------------------------------------
	// CANCELLED
	// ---------------------------------------------------------

	if parent.Err() != nil {
		log.Printf(
			"Execution cancelled. Killing %s",
			containerName,
		)

		removeCancelled(containerName)

		return dockerRunResult{exitCode: 1, runtimeMs: runtimeMs}, parent.Err()
	}

	// ---------------------------------------------------------
	// TIMEOUT
	// ---------------------------------------------------------

	if ctx.Err() == context.DeadlineExceeded {

		removeContainer(containerName)

		return dockerRunResult{
			stderr:    "Execution timed out after 5 seconds.",
			exitCode:  124,
			runtimeMs: runtimeMs,
		}, context.DeadlineExceeded
	}

	// ---------------------------------------------------------
	// Docker / runtime error
	// ---------------------------------------------------------

	if err != nil {
		exitCode := 1

		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		}

		// Remove container if it still exists.
		removeContainer(containerName)

		return dockerRunResult{
			stdout:          stdout.Buffer.String(),
			stderr:          stderr.Buffer.String(),
			stdoutTruncated: stdout.Truncated,
			stderrTruncated: stderr.Truncated,
			exitCode:        exitCode,
			runtimeMs:       runtimeMs,
		}, err
	}

	// ---------------------------------------------------------
	// Successful execution
	// ---------------------------------------------------------

	removeContainer(containerName)

	return dockerRunResult{
		stdout:          stdout.Buffer.String(),
		stderr:          stderr.Buffer.String(),
		stdoutTruncated: stdout.Truncated,
		stderrTruncated: stderr.Truncated,
		exitCode:        0,
		runtimeMs:       runtimeMs,
	}, nil
}

// ---------------------------------------------------------
// POST /run
// ---------------------------------------------------------

func runCode(w http.ResponseWriter, r *http.Request) {

	started := time.Now()
	logger := requestLogger(w)
	outcome := "invalid"
	defer func() {
		elapsed := time.Since(started)
		metrics.record(outcome, elapsed)
		logger.Info("complete", "outcome", outcome, "duration_ms", elapsed.Milliseconds())
	}()
	logger.Info("validation")
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{
			"error": "Method not allowed",
		})
		return
	}

	// Read and check the whole request before taking the execution slot, so
	// that a slow or bad request doesn't keep others from running.
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodySize))
	if errors.Is(err, os.ErrDeadlineExceeded) {
		writeJSON(w, http.StatusRequestTimeout, map[string]string{
			"error": "Request body was not received in time",
		})
		return
	}

	var req RunRequest

	if err != nil || json.Unmarshal(body, &req) != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "Invalid request body",
		})
		return
	}

	// Ends when the client goes away: a cancelled run, or a closed tab.
	ctx := r.Context()

	// ---------------------------------------------------------
	// Validation
	// ---------------------------------------------------------

	files, err := sourceFiles(req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": err.Error(),
		})
		return
	}

	if len(req.Input) > maxInputSize {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "Input too large. Maximum size is 10 KB.",
		})
		return
	}

	// One execution at a time on the small server.
	if !runLock.TryLock() {
		outcome = "busy"
		w.Header().Set("Retry-After", "1")
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{
			"error": "Runner is busy. Please try again in a moment.",
		})
		return
	}

	defer runLock.Unlock()

	outcome = "workspace_error"
	compilerImage := getenv(
		"GOLAB_COMPILER_IMAGE",
		defaultCompilerImage,
	)

	runtimeImage := getenv(
		"GOLAB_RUNTIME_IMAGE",
		defaultRuntimeImage,
	)

	// ---------------------------------------------------------
	// Temporary workspace
	// ---------------------------------------------------------

	dir, err := os.MkdirTemp("", "golab-*")
	if err != nil {

		writeJSON(w, http.StatusInternalServerError, map[string]string{
			"error": "Could not create workspace",
		})
		return
	}

	defer func() { logger.Info("cleanup", "success", os.RemoveAll(dir) == nil) }()

	// Container user 10001 needs access.
	if err := os.Chmod(dir, 0777); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{
			"error": "Could not configure workspace",
		})
		return
	}

	for _, file := range files {
		if err := os.WriteFile(
			filepath.Join(dir, file.Name),
			[]byte(file.Content),
			0644,
		); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{
				"error": "Could not write source file",
			})
			return
		}
	}

	// Total runner time starts after validation/workspace setup.
	totalStart := time.Now()

	// ---------------------------------------------------------
	// COMPILE
	// ---------------------------------------------------------

	logger.Info("compile")
	compileOutput,
		compileTruncated,
		compileExitCode,
		compileRuntime,
		compileErr := compileInDocker(
		ctx,
		dir,
		compilerImage,
		files,
	)

	logger.Info("compile_finished", "duration_ms", compileRuntime, "exit_code", compileExitCode)
	// Nobody is waiting for an answer any more.
	if ctx.Err() != nil {
		return
	}
	if compileExitCode == 124 {
		outcome = "compile_timeout"
		writeJSON(w, http.StatusOK, RunResponse{
			Stdout:      "",
			Stderr:      "Compilation timed out after 90 seconds.",
			ExitCode:    124,
			Runtime:     compileRuntime,
			CompileMs:   compileRuntime,
			ExecutionMs: 0,
			TotalMs:     time.Since(totalStart).Milliseconds(),
		})
		return
	}

	if compileErr != nil {
		outcome = "compile_error"
		writeJSON(w, http.StatusOK, RunResponse{
			Stdout:          "",
			Stderr:          compileOutput,
			StderrTruncated: compileTruncated,
			ExitCode:        compileExitCode,
			Runtime:         compileRuntime,
			CompileMs:       compileRuntime,
			ExecutionMs:     0,
			TotalMs:         time.Since(totalStart).Milliseconds(),
		})
		return
	}

	// ---------------------------------------------------------
	// RUN
	// ---------------------------------------------------------

	logger.Info("execution")
	res, runErr := runInDocker(
		ctx,
		dir,
		runtimeImage,
		req.Input,
	)

	logger.Info("execution_finished", "duration_ms", res.runtimeMs, "exit_code", res.exitCode)
	if ctx.Err() != nil {
		return
	}
	if res.exitCode == 124 {
		outcome = "execution_timeout"
		writeJSON(w, http.StatusOK, RunResponse{
			Stdout:      "",
			Stderr:      "Execution timed out after 5 seconds.",
			ExitCode:    124,
			Runtime:     res.runtimeMs,
			CompileMs:   compileRuntime,
			ExecutionMs: res.runtimeMs,
			TotalMs:     time.Since(totalStart).Milliseconds(),
		})
		return
	}

	if runErr != nil {
		outcome = "execution_error"
		writeJSON(w, http.StatusOK, RunResponse{
			Stdout:          res.stdout,
			Stderr:          res.stderr,
			StdoutTruncated: res.stdoutTruncated,
			StderrTruncated: res.stderrTruncated,
			ExitCode:        res.exitCode,
			Runtime:         res.runtimeMs,
			CompileMs:       compileRuntime,
			ExecutionMs:     res.runtimeMs,
			TotalMs:         time.Since(totalStart).Milliseconds(),
		})
		return
	}

	// ---------------------------------------------------------
	// Result
	outcome = "success"
	// ---------------------------------------------------------

	writeJSON(w, http.StatusOK, RunResponse{
		Stdout:          res.stdout,
		Stderr:          res.stderr,
		StdoutTruncated: res.stdoutTruncated,
		StderrTruncated: res.stderrTruncated,
		ExitCode:        res.exitCode,
		Runtime:         res.runtimeMs,
		CompileMs:       compileRuntime,
		ExecutionMs:     res.runtimeMs,
		TotalMs:         time.Since(totalStart).Milliseconds(),
	})
}

func main() {
	if os.Getenv("GOLAB_METRICS") == "1" {
		private := http.NewServeMux()
		private.Handle("GET /metrics", metrics)
		go func() {
			server := &http.Server{Addr: "127.0.0.1:9090", Handler: private, ReadHeaderTimeout: 5 * time.Second}
			if err := server.ListenAndServe(); err != nil {
				log.Printf("metrics unavailable: %v", err)
			}
		}()
	}
	mux := http.NewServeMux()

	mux.HandleFunc("/health", health)
	run := http.HandlerFunc(runCode)
	if perMinute := intFromEnv("GOLAB_RUNS_PER_MINUTE", defaultRunsPerMinute, 0); perMinute > 0 {
		run = newRateLimiter(perMinute, intFromEnv("GOLAB_RUN_BURST", defaultRunBurst, 1)).limit(run)
	}
	mux.Handle("/run", run)

	snippets := &snippetStore{
		dir: getenv("GOLAB_SNIPPET_DIR", defaultSnippetDir),
		max: maxSnippets,
	}
	snippets.register(mux)
	go func() {
		for {
			snippets.cleanup()
			time.Sleep(time.Hour)
		}
	}()

	handler := enableCORS(mux)

	port := os.Getenv("PORT")

	if port == "" {
		port = "8080"
	}

	address := "0.0.0.0:" + port

	log.Printf(
		"GoLab runner running on %s",
		address,
	)

	log.Println("Docker sandbox mode enabled")

	if err := newServer(address, handler).ListenAndServe(); err != nil {
		log.Fatal(err)
	}
}
