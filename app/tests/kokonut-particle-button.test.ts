import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ParticleButton from "@/components/kokonutui/particle-button";

/**
 * Kokonut UI install smoke test. Proves the @kokonutui registry component is
 * importable from the project's `@/` alias, is a valid React component, and
 * renders (SSR) without crashing — i.e. it is usable by the app's component
 * layer. Uses react-dom/server so no jsdom / @testing-library setup is needed.
 *
 * Written as .ts (no JSX) to match the repo's tests-with-.ts convention.
 */
describe("Kokonut UI — ParticleButton", () => {
  it("is a defined React component", () => {
    expect(ParticleButton).toBeDefined();
    expect(typeof ParticleButton).toBe("function");
  });

  it("renders its idle label to static markup without crashing", () => {
    const html = renderToStaticMarkup(
      createElement(
        ParticleButton,
        { onClick: () => Promise.resolve() },
        "Run agent task",
      ),
    );
    expect(html).toContain("Run agent task");
    expect(html).toContain("<button");
  });

  it("accepts the pending/success/error label props", () => {
    const html = renderToStaticMarkup(
      createElement(
        ParticleButton,
        { pendingLabel: "Running…", successLabel: "Done", errorLabel: "Failed" },
        "Start",
      ),
    );
    expect(html).toContain("Start");
    expect(html).toContain("<button");
  });
});
