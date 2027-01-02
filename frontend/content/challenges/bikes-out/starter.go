package main

import "fmt"

func main() {
	left := map[int]int{} // the number of a bike, and the minute it left

	for {
		var action string
		var bike, minute int
		if _, err := fmt.Scan(&action, &bike, &minute); err != nil {
			break // the input has ended
		}

		// TODO: remember a bike that leaves, print the ride of one that is back.
	}

	fmt.Println("still out:", len(left))
}
