package main

import (
	"bufio"
	"fmt"
	"os"
)

const perCharacter = 60

func main() {
	scanner := bufio.NewScanner(os.Stdin)
	scanner.Scan()
	text := scanner.Text()

	// TODO: this counts bytes, and it counts the spaces too.
	characters := len(text)

	fmt.Println(characters*perCharacter, "ms")
}
