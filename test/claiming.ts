import type { Exported, ImportAnswer, Pod } from "cascade-runtime";

/** The app a test's pod is opened with, so that it has sessions. */
export const APP = { name: "cascade-starter-kit-tests", version: "0.0.0" };

/**
 * An import, on a session for the pod's subject (the pod must be opened with an app), after which the person said yes
 * to every patient it names: it files the records, an About for each patient it leaves unclaimed, and then the matcher
 * runs on the import, which an About filed after it would not match again. An import claims nothing by itself.
 * Self-contained, so a page runs it from its source.
 */
export async function importClaimingEveryProfile(
  pod: Pod,
  files: string | Exported,
): Promise<ImportAnswer> {
  const session = await pod.session({ requestingPerson: pod.subject });
  const filed = await session.import(files, { match: false });
  if ("written" in filed) return filed;
  const unclaimed = new Set(
    filed.profiles.filter(({ claimed }) => !claimed).map(({ ref }) => ref),
  );
  for (const item of pod.store.review()) {
    if (
      item.kind !== "profile-unanswered" ||
      item.answers === undefined ||
      !unclaimed.has(item.aboutRef ?? "")
    )
      continue;
    const said = await session.write.judge({
      id: `urn:uuid:${crypto.randomUUID()}`,
      ...item.answers.isMe,
    });
    if ("written" in said)
      throw new Error(
        `the About of ${item.aboutRef} was refused: ${JSON.stringify(said)}`,
      );
  }
  if (filed.activity !== undefined) await pod.match(filed.activity);
  return filed;
}
