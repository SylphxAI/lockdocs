import { createServer, type IncomingHttpHeaders } from "node:http";

export interface RecordedRequest {
  method: string;
  path: string;
  search: string;
  headers: IncomingHttpHeaders;
  body: string;
  aborted: boolean;
}

export interface LoopbackReply {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  hang?: boolean;
}

export interface LoopbackServer {
  url: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

export async function startLoopbackServer(
  handler: (req: RecordedRequest, index: number) => LoopbackReply | Promise<LoopbackReply>,
): Promise<LoopbackServer> {
  const requests: RecordedRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const parsed = new URL(req.url ?? "/", "http://127.0.0.1");
      const recorded: RecordedRequest = {
        method: req.method ?? "GET",
        path: parsed.pathname,
        search: parsed.search,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
        aborted: false,
      };
      res.on("close", () => {
        if (!res.writableEnded) recorded.aborted = true;
      });
      const index = requests.push(recorded) - 1;
      void Promise.resolve()
        .then(() => handler(recorded, index))
        .then((reply) => {
          if (reply.hang || res.destroyed || res.writableEnded) return;
          const headers: Record<string, string> = { ...(reply.headers ?? {}) };
          const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
          let payload: string | undefined;
          if (reply.body === null || reply.body === undefined) {
            payload = undefined;
          } else if (typeof reply.body === "string") {
            payload = reply.body;
          } else {
            payload = JSON.stringify(reply.body);
            if (!hasContentType) headers["content-type"] = "application/json";
          }
          res.writeHead(reply.status ?? 200, headers);
          res.end(payload);
        })
        .catch(() => {
          if (!res.destroyed && !res.writableEnded) {
            res.writeHead(500, { "content-type": "application/json" });
            res.end(JSON.stringify({ error: "loopback_handler_error" }));
          }
        });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected TCP loopback address");
  return {
    url: `http://127.0.0.1:${addr.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
