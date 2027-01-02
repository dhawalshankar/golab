A small cinema has the rows `A` to `H`, and each row has the seats 1 to 12.
Every line of the input is a seat that somebody typed in: one character for the
row, and the number of the seat right behind it.

Print one line for each seat. If it exists, print it like `row C, seat 7`. If
not, print the first thing that is wrong:

- `no row K` if there is no such row
- `x is not a number` if `strconv.Atoi` can't read what comes after the row
- `no seat 15` if the row has no seat with that number

Put the checks into `parseSeat`. It returns the row and the seat, or an error.
Only `main` prints something.
