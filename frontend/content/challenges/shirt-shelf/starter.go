package main

import "fmt"

type Shirt struct {
	size  string
	color string
}

func main() {
	var shirts []Shirt

	for {
		var shirt Shirt
		if _, err := fmt.Scan(&shirt.size, &shirt.color); err != nil {
			break // the input has ended
		}
		shirts = append(shirts, shirt)
	}

	// TODO: sort the shirts.

	for _, shirt := range shirts {
		fmt.Println(shirt.size, shirt.color)
	}
}
