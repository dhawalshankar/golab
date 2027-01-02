A shop gets a box full of shirts. Every line of the input is one shirt, with its
size and its color. The sizes are `S`, `M`, `L` and `XL`, and a color is one
word in small letters.

Print the shirts in the order in which they go on the shelf, one per line and
written like in the input:

- the smallest size comes first
- shirts of the same size are sorted by color, from `a` to `z`

As plain text `L` comes before `M` and `S`, so sorting the lines is not enough.
Tell `slices.SortFunc` how to compare two shirts.
