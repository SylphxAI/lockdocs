import { expect, test } from "@playwright/test";

test("serves HSTS on pages, assets, API, redirects and errors", async ({ request }) => {
  const cases = [["/", 200], ["/api/health", 200], ["/favicon.ico", 200], ["/hsts-test-not-found", 404], ["/privacy", 308]] as const;
  await Promise.all(cases.map(async ([path, status]) => {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(status);
    expect(response.headers()["strict-transport-security"], path).toBe("max-age=63072000; includeSubDomains");
  }));
});
