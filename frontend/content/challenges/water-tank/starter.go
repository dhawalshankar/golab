package main

import "fmt"

type Tank struct {
	size    int
	level   int
	spilled int
}

func (t *Tank) fill(liters int) {
	// TODO: add the liters, and count what doesn't fit as spilled.
}

func (t *Tank) use(liters int) {
	// TODO: take the liters out, but never more than there are.
}

func main() {
	var tank Tank
	fmt.Scan(&tank.size)

	for {
		var action string
		var liters int
		if _, err := fmt.Scan(&action, &liters); err != nil {
			break // the input has ended
		}

		switch action {
		case "fill":
			tank.fill(liters)
		case "use":
			tank.use(liters)
		}
	}

	fmt.Println("level:", tank.level)
	fmt.Println("spilled:", tank.spilled)
}
