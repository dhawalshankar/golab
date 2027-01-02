package main

import "fmt"

func main() {
	rail := []int{}

	for {
		var action string
		if _, err := fmt.Scan(&action); err != nil {
			break // the input has ended
		}

		ticket := 0
		if action != "done" {
			fmt.Scan(&ticket)
		}

		// TODO: change the rail.
	}

	// TODO: print only the numbers, or empty.
	fmt.Println(rail)
}
