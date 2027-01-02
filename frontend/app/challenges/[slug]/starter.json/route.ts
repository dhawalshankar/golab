import { notFound } from "next/navigation";

import { getChallenge, readChallenges } from "@/lib/challenges";

// What the playground needs, as a static file for each challenge.
export const dynamicParams = false;

export function generateStaticParams() {
  return readChallenges().map(({ slug }) => ({ slug }));
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/challenges/[slug]/starter.json">,
) {
  const { title, goal, starter, examples } =
    getChallenge((await params).slug) ?? notFound();

  return Response.json({
    title,
    goal,
    starter,
    input: examples[0].input,
    examples: examples.map(({ input, output }) => ({ input, output })),
  });
}
