import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { closeStoryPods, said } from "./fixtures.js";

after(closeStoryPods);

/**
 * The page says a File menu's note in words. The rest of what a page says is cascade-runtime/app's, which tests it.
 */
describe("Saying a File menu's note · didNote()", () => {
  describe("didNote(query, kits)", () => {
    const noted = (query: string, kits: string[] = []) =>
      said.didNote(new URLSearchParams(query), kits);

    it("says how many pods were deleted: `Deleted 3 pods.`, `Deleted 1 pod.`", () => {
      assert.equal(noted("deleted=3"), "Deleted 3 pods.");
      assert.equal(noted("deleted=1"), "Deleted 1 pod.");
    });

    it("says `There was no pod to delete.` for a count of none", () => {
      assert.equal(noted("deleted=0"), "There was no pod to delete.");
    });

    it("names the people whose pods are back after a reset: `Reset: Alex Rivera and Priya Natarajan are back.`", () => {
      assert.equal(
        noted("pod=alex-rivera&reset", ["alex-rivera", "priya-natarajan"]),
        "Reset: Alex Rivera and Priya Natarajan are back.",
      );
    });

    it("returns undefined for a count that is no whole number", () => {
      assert.equal(noted("deleted=some"), undefined);
    });

    it("returns undefined for a query that says neither", () => {
      assert.equal(noted("pod=alex-rivera"), undefined);
    });
  });
});

/**
 * An "Ask about this" button sends a first question that fits the kind of thing it sits beside, and an empty chat
 * offers up to four questions. Each is offered only when the pod holds what answers it.
 */
describe("Questions the chat offers before a person types · firstQuestion(), suggestedQuestions()", () => {
  describe("firstQuestion(context)", () => {
    for (const [context, question, title] of [
      [
        { kind: "finding", key: "k" },
        "What does this change show?",
        "returns `What does this change show?` for a lab change",
      ],
      [
        { kind: "trend", test: "t" },
        "What does this trend show?",
        "returns `What does this trend show?` for a trend",
      ],
      [
        { kind: "entry", id: "e" },
        "What is this, and where did it come from?",
        "returns `What is this, and where did it come from?` for a view entry",
      ],
    ] as const)
      it(title, () => {
        assert.equal(said.firstQuestion(context), question);
      });

    it("returns undefined for a kind it does not know, a name every object has, such as `toString`, included", () => {
      assert.equal(said.firstQuestion({ kind: "other" }), undefined);
      assert.equal(said.firstQuestion({ kind: "toString" }), undefined);
      assert.equal(said.firstQuestion(undefined), undefined);
    });
  });

  describe("suggestedQuestions(kinds)", () => {
    const FIRST = "Find anything interesting in this pod";

    it("offers `Find anything interesting in this pod` when the pod holds any entry", () => {
      assert.deepEqual(
        said.suggestedQuestions([{ kind: "allergy", entries: 2 }]),
        [FIRST],
      );
    });

    it("offers the two medication questions after it when the pod holds medications", () => {
      assert.deepEqual(
        said.suggestedQuestions([
          { kind: "allergy", entries: 0 },
          { kind: "medication", entries: 3 },
        ]),
        [
          FIRST,
          "What are my active medications?",
          "Which medications have I stopped?",
        ],
      );
    });

    it("offers none for a pod with no entry", () => {
      assert.deepEqual(
        said.suggestedQuestions([{ kind: "medication", entries: 0 }]),
        [],
      );
      assert.deepEqual(said.suggestedQuestions([]), []);
    });
  });
});
