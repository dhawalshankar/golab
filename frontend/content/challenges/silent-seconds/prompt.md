A talk was written down by a machine. Every line is something that was said, and
an empty line stands for one second of silence.

Read all lines until the input ends. Then print two lines:

- `spoken:` and the number of lines that were said
- `silent:` and the number of seconds in which nobody spoke

The talk can also start or end with silence. `fmt.Scan` skips empty lines, so it
doesn't help here. `bufio.Scanner` gives you every single line.
