import { expect, test } from "bun:test";
import { APP_NAME } from "../src/app/version.ts";

test("app name is set", () => {
  expect(APP_NAME).toBe("Emmenwood Designer");
});
