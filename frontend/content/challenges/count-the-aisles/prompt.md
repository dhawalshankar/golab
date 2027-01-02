A supermarket counts its stock. Every line of the input is one aisle, with the
number of items on each of its shelves.

Count each aisle in its own goroutine, like people who work at the same time,
and send the sums over a channel. Print the sum of every aisle in the order of
the input, like `aisle 1: 20`. Then print the sum of all aisles, like
`total: 52`.

Nobody knows which goroutine is done first. That is why a `Count` has the number
of its aisle next to the sum.
