import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

const at = (event: string, date = new Date()) =>
  console.log(`AT ${event} ${date.toISOString().slice(11, 23)}`);

export default class AtReporter implements Reporter {
  #started = false;

  onBegin() {
    at("tests-loaded");
  }

  onTestBegin(_test: TestCase, result: TestResult) {
    if (!this.#started) {
      this.#started = true;
      at("first-test", result.startTime);
    }
  }

  onEnd() {
    at("tests-ended");
  }
}
