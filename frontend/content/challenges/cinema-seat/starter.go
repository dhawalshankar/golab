package main

import (
	"errors"
	"fmt"
)

// parseSeat splits a seat like C7 into its row and its number.
func parseSeat(text string) (row string, seat int, err error) {
	// TODO: check the row, read the number, check the seat.
	return "", 0, errors.New("not checked yet")
}

func main() {
	for {
		var text string
		if _, err := fmt.Scan(&text); err != nil {
			break // the input has ended
		}

		row, seat, err := parseSeat(text)
		if err != nil {
			fmt.Println(err)
			continue
		}
		fmt.Printf("row %s, seat %d\n", row, seat)
	}
}
