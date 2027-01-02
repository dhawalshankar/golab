# Challenges

Every folder in here is one challenge on `/challenges`. The name of the folder
is its address, so it can only have `a-z`, `0-9` and `-`, and it should stay the
same once it is online.

## Add a challenge

1. Copy one of the folders and rename it.
2. Change the three files in it, see below.
3. Solve it yourself, and run your solution on every example. It has to print
   exactly what the example says. The solution doesn't go into this repo.
4. Run `npm test` in `frontend`. It lists everything that is wrong, with the
   file and the field. The build fails for the same reasons.

   ```text
   word-count/challenge.json: difficulty must be easy, medium or hard
   ```

5. Run `npm run dev`, read your challenge at `/challenges/<folder>` and open it
   in the playground.

### `challenge.json`

- `title`: short, and different from all the others
- `topic`: the part of Go it is about, in small letters. Use one that is there
  already if it fits
- `difficulty`: `easy`, `medium` or `hard`
- `goal`: what somebody can do after solving it, in one sentence
- `examples`: one or more, each with an `input` and an `output`. Write them
  exactly as the program reads and prints them, with a `\n` at the end of every
  line. An example can also have a `note` that explains it
- `author`: your name, or your name on GitHub
- `license`: the license of the text and the code, `MIT` if they are your own

Everything is required, except `note`. The input of the first example is in the
stdin box when the challenge opens in the playground.

### `prompt.md`

The task: what the input looks like, and exactly what to print. It can have
paragraphs, lists with `- ` and `` `code` ``. Everything else, like headings,
links or HTML, shows up as plain text. A `note` can have `` `code` `` too.

### `starter.go`

The code in the editor when somebody opens the challenge. It has `package main`,
it compiles, and it reads the input already, so it can run right away. The part
to learn is missing, with a `TODO` in its place.

The runner takes 10 KB of code and 10 KB of input, so the starter and the input
of an example can't be bigger than that.

## Where it can come from

Write it yourself, or take something that its license allows us to publish here.
Tasks from other practice sites are not okay, also not with other names and
numbers in them. If yours is based on the work of somebody else, name the source
in `author`, for example `Asha, based on a task by Ben (https://example.com)`,
and its license in `license`.

## What a reviewer looks at

- It is about one thing in Go, and the goal says which one.
- The prompt is clear about the input and the output, and it has no tricks.
- A solution prints exactly what the examples say.
- The starter compiles and reads the input, but it is not the solution.
- The difficulty fits the challenges that are there already.
- It is clear who wrote it, and the license allows it.
