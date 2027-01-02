package main

import (
	"bufio"
	"fmt"
	"os"
)

func main() {
	spoken, silent := 0, 0

	scanner := bufio.NewScanner(os.Stdin)
	for scanner.Scan() {
		line := scanner.Text()

		// TODO: an empty line is silence, every other line was spoken.
		_ = line
	}

	fmt.Println("spoken:", spoken)
	fmt.Println("silent:", silent)
}
