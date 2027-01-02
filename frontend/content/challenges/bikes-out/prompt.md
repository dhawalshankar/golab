A shop rents out bikes and writes down every ride. A line of the input has an
action, the number of a bike, and the time in minutes since the shop opened:

- `out 7 10` means that bike 7 left at minute 10
- `back 7 25` means that bike 7 came back at minute 25

Each time a bike comes back, print how long it was away, like `bike 7: 15 min`.
When the input ends, print how many bikes are still on the road, like
`still out: 1`.

A bike that is back can go out again. Only a bike that is out comes back.
