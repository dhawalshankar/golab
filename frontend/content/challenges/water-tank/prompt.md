A garden has a water tank that is empty in the morning. The first line of the
input is the number of liters that fit into it. Every other line is one of
these:

- `fill 30` pours 30 liters into the tank, and what doesn't fit is spilled
- `use 30` takes 30 liters out, or everything if there is less

When the input ends, print two lines: `level:` with the liters in the tank, and
`spilled:` with all the liters that didn't fit.

Write `fill` and `use` as methods of `Tank`. They have the receiver `*Tank`, a
pointer, because a method with the receiver `Tank` would only change a copy.
