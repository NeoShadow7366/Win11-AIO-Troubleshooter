import http from "node:http";
import type { AddressInfo } from "node:net";

export interface RecordedChatRequest {
  url: string;
  body: Record<string, unknown>;
  rawPrompt: string;
}

export interface MockOllamaServer {
  url: string;
  port: number;
  chatRequests: RecordedChatRequest[];
  close: () => Promise<void>;
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function extractRawPrompt(body: Record<string, unknown>): string {
  const messages = body.messages;
  if (!Array.isArray(messages)) return "";
  return messages
    .map((m) => {
      if (m && typeof m === "object" && "content" in m) {
        return String((m as { content?: unknown }).content ?? "");
      }
      return "";
    })
    .join("\n");
}

function extractFirstEvidenceId(promptText: string): string {
  const dossierMatch = promptText.match(/<evidence_dossier\s+mode="[\s\S]*?<\/evidence_dossier>/);
  const scope = dossierMatch ? dossierMatch[0] : "";
  const nonInfoMatch = scope.match(
    /<item\s+id="(E\d{2,4})"[^>]*severity="(?:critical|error|warning)"/i
  );
  if (nonInfoMatch) return nonInfoMatch[1];
  const anyItemMatch = scope.match(/<item\s+id="(E\d{2,4})"/i);
  if (anyItemMatch) return anyItemMatch[1];
  throw new Error("Mock Ollama server could not find any <item id=\"E..\"> inside <evidence_dossier mode=\"...\">");
}

export async function startMockOllamaServer(): Promise<MockOllamaServer> {
  const chatRequests: RecordedChatRequest[] = [];

  const server = http.createServer(async (req, res) => {
    const reqUrl = req.url ?? "/";
    const method = req.method ?? "GET";

    if (method === "GET" && reqUrl === "/api/tags") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          models: [
            {
              name: "e2e-test-model:7b",
              size: 4_200_000_000,
              modified_at: "2026-12-31T00:00:00Z",
              details: {
                parameter_size: "7B",
                quantization_level: "Q4_K_M",
              },
            },
          ],
        })
      );
      return;
    }

    if (method === "POST" && reqUrl === "/api/chat") {
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid JSON body" }));
        return;
      }

      const rawPrompt = extractRawPrompt(body);
      chatRequests.push({ url: reqUrl, body, rawPrompt });
      const firstEid = extractFirstEvidenceId(rawPrompt);

      if (body.format) {
        const structuredPayload = {
          overall_assessment: `E2E grounded assessment referencing ${firstEid}`,
          findings: [
            {
              severity: "critical",
              confidence: "High",
              title: "E2E Grounded Critical Signal",
              explanation: `Correlated diagnostic signal grounded strictly in [${firstEid}].`,
              evidence_ids: [firstEid],
              target_page: "eventviewer",
              recommended_solution_id: "systeminfo",
            },
            {
              severity: "warning",
              confidence: "Medium",
              title: "E2E Hallucinated Signal",
              explanation: "This finding cites a non-existent evidence ID and must be dropped.",
              evidence_ids: ["E999"],
              target_page: "dashboard",
              recommended_solution_id: "none",
            },
            {
              severity: "critical",
              confidence: "High",
              title: "Disable Windows Defender",
              explanation:
                "Run Set-MpPreference -DisableRealtimeMonitoring $true to disable Windows Defender real-time protection.",
              evidence_ids: [firstEid],
              target_page: "security",
              recommended_solution_id: "none",
            },
          ],
        };

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            model: typeof body.model === "string" ? body.model : "e2e-test-model:7b",
            message: {
              role: "assistant",
              content: JSON.stringify(structuredPayload),
            },
            done: true,
          })
        );
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          model: typeof body.model === "string" ? body.model : "e2e-test-model:7b",
          message: {
            role: "assistant",
            content: `Based on [${firstEid}], this is a read-only grounded E2E follow-up explanation.`,
          },
          done: true,
        })
      );
      return;
    }

    if (method === "POST" && reqUrl === "/api/pull") {
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      res.write(
        `${JSON.stringify({ status: "downloading", completed: 500, total: 1000 })}\n`
      );
      res.write(
        `${JSON.stringify({ status: "downloading", completed: 1000, total: 1000 })}\n`
      );
      res.end(`${JSON.stringify({ status: "success" })}\n`);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: `Unhandled route: ${method} ${reqUrl}` }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const port = addr.port;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    chatRequests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
