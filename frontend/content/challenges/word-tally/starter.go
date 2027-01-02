package main

import (
	"bufio"
	"fmt"
	"os"
	"sort"
	"strings"
)

func main() {
	var words []string

	scanner := bufio.NewScanner(os.Stdin)
	for scanner.Scan() {
		words = append(words, strings.Fields(scanner.Text())...)
	}

	counts := make(map[string]int)

	for _, word := range words {
		_ = word // TODO: count how many times this word appears.
	}

	keys := make([]string, 0, len(counts))
	for word := range counts {
		keys = append(keys, word)
	}

	sort.Strings(keys)

	for _, word := range keys {
		fmt.Printf("%s: %d\n", word, counts[word])
	}
}
