package main

import (
	"bufio"
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Count is the result for one aisle.
type Count struct {
	aisle int
	sum   int
}

func countAisle(aisle int, shelves []int, counts chan<- Count) {
	// TODO: add up the shelves and send a Count.
}

func main() {
	var aisles [][]int

	scanner := bufio.NewScanner(os.Stdin)
	for scanner.Scan() {
		var shelves []int
		for _, word := range strings.Fields(scanner.Text()) {
			items, _ := strconv.Atoi(word)
			shelves = append(shelves, items)
		}
		aisles = append(aisles, shelves)
	}

	counts := make(chan Count)
	for aisle, shelves := range aisles {
		// TODO: this waits for every aisle. Start a goroutine instead.
		countAisle(aisle, shelves, counts)
	}

	sums := make([]int, len(aisles))
	// TODO: receive one Count for every aisle and put it into sums.

	total := 0
	for aisle, sum := range sums {
		fmt.Printf("aisle %d: %d\n", aisle+1, sum)
		total += sum
	}
	fmt.Println("total:", total)
}
