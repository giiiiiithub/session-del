/**
 * Host typert artifact: discovered automatically by @deepseek-ai/dsh-typert-loader
 * through the package's "./typert" export and registered into ctx.typert,
 * which the typert gateway consults for strict dispatch codecs.
 */
import { z } from "zod";

const PACKAGE = "dsh-session-del";
const NS = "session-del";

const sessionDelErrorSchema = z.object({
  code: z.string(),
  message: z.string()
});

const deleteRequestSchema = z.object({
  sessionId: z.string().min(1),
  title: z.string().optional()
});

const deleteResultSchema = z.union([
  z.object({ ok: z.literal(true), value: z.object({ deleted: z.literal(true), trashDir: z.string() }) }),
  z.object({ ok: z.literal(false), error: sessionDelErrorSchema })
]);

/** One descriptor in the generated-typert shape (see dsh-terminal for the pattern). */
function def(method, requestSchema, requestType, resultSchema, resultType) {
  return {
    id: `${PACKAGE}#${NS}/${method}`,
    service: NS,
    namespace: NS,
    method,
    invocation: { kind: "direct" },
    parameters: [
      {
        name: "request",
        wire: "request",
        source: "json",
        codec: { mode: "strict", typeSymbol: `${PACKAGE}/types#${requestType}`, schema: requestSchema }
      }
    ],
    result: { mode: "strict", typeSymbol: `${PACKAGE}/types#${resultType}`, schema: resultSchema },
    sourceLocation: { file: "lib/index.js", line: 1, column: 1 }
  };
}

export const TYPERT = {
  package: PACKAGE,
  face: "host",
  schemas: [{ name: "sessionDelError", schema: sessionDelErrorSchema }],
  invocations: [
    def("delete", deleteRequestSchema, "SessionDelDeleteRequest", deleteResultSchema, "SessionDelDeleteResult")
  ],
  model: {
    services: [
      {
        description:
          "Soft-delete DSH sessions: move a session's data directory into the DSH-home trash (~/.dsh/trash/sessions) and detach its workspace accounting. Live sessions are refused.",
        summary: "Soft-delete sessions into the DSH-home trash.",
        tags: [],
        jsDoc: "/**\n * Soft-delete DSH sessions.\n */",
        key: NS,
        exportName: "SessionDelService",
        members: [
          { kind: "method", name: "delete", signature: "async delete(request: SessionDelDeleteRequest): Promise<SessionDelDeleteResult>" }
        ],
        types: [
          { name: "SessionDelDeleteRequest", declaration: "export interface SessionDelDeleteRequest { readonly sessionId: string; readonly title?: string; }" },
          { name: "SessionDelDeleteResult", declaration: "export type SessionDelDeleteResult = { ok: true; value: { deleted: true; trashDir: string } } | { ok: false; error: SessionDelError };", },
          { name: "SessionDelError", declaration: "export interface SessionDelError { readonly code: string; readonly message: string; }" }
        ]
      }
    ],
    events: [],
    objects: []
  }
};

export default TYPERT;
