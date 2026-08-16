window.__ModuleLoader__.load({
	id: "dsh-session-del",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		// dsh-session-del browser half: mounts the `session-del` Remote
		// namespace so the (patched) sidebar bundle can call
		// ctx.remote.namespaces.get("session-del").service.delete({ sessionId }).
		//
		// Self-contained on purpose: the browser module table has no zod, so the
		// descriptor codecs carry minimal parse-only validators (the client
		// gateway only ever calls codec.schema.parse(value)).

		const NS = "session-del";
		const PACKAGE = "dsh-session-del";

		// ── minimal schema helpers (parse-only, zod-v4 call-compatible) ──────
		function schemaObject(fields) {
			return {
				parse(value) {
					if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("expected an object");
					const out = {};
					for (const key of Object.keys(fields)) {
						const check = fields[key];
						if (check !== void 0) out[key] = check.parse(value[key]);
						else if (value[key] !== void 0) out[key] = value[key];
					}
					return out;
				}
			};
		}
		function schemaString() {
			return {
				parse(value) {
					if (typeof value !== "string") throw new Error("expected a string");
					return value;
				}
			};
		}
		function schemaOptional(inner) {
			return {
				parse(value) {
					if (value === void 0) return void 0;
					return inner.parse(value);
				}
			};
		}
		function schemaLiteral(literal) {
			return {
				parse(value) {
					if (value !== literal) throw new Error(`expected ${JSON.stringify(literal)}`);
					return value;
				}
			};
		}
		function schemaUnion(alternatives) {
			return {
				parse(value) {
					for (const alternative of alternatives) {
						try {
							return alternative.parse(value);
						} catch {
							/* try the next alternative */
						}
					}
					throw new Error("value matched no union alternative");
				}
			};
		}
		function schemaObjectWithUnknownFields() {
			return {
				parse(value) {
					if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("expected an object");
					return value;
				}
			};
		}

		const sessionDelErrorSchema = schemaObject({
			code: schemaString(),
			message: schemaString()
		});
		const deleteRequestSchema = schemaObject({
			sessionId: schemaString(),
			title: schemaOptional(schemaString())
		});
		const deleteResultSchema = schemaUnion([
			schemaObject({
				ok: schemaLiteral(true),
				value: schemaObject({
					deleted: schemaLiteral(true),
					trashDir: schemaString()
				})
			}),
			schemaObject({
				ok: schemaLiteral(false),
				error: sessionDelErrorSchema
			})
		]);

		/** One descriptor in the generated-typert shape (see dsh-terminal for the pattern). */
		function def(method, requestSchema, requestType, resultSchema, resultType) {
			return {
				id: PACKAGE + "#" + NS + "/" + method,
				service: NS,
				namespace: NS,
				method,
				invocation: { kind: "direct" },
				parameters: [
					{
						name: "request",
						wire: "request",
						source: "json",
						codec: { mode: "strict", typeSymbol: PACKAGE + "/types#" + requestType, schema: requestSchema }
					}
				],
				result: { mode: "strict", typeSymbol: PACKAGE + "/types#" + resultType, schema: resultSchema },
				sourceLocation: { file: "lib/client.js", line: 1, column: 1 }
			};
		}

		const TYPERT_REMOTE = {
			package: PACKAGE,
			descriptors: [
				def("delete", deleteRequestSchema, "SessionDelDeleteRequest", deleteResultSchema, "SessionDelDeleteResult")
			]
		};

		const inject = ["remote"];

		async function apply(ctx) {
			const dispose = await ctx.remote.$mount(TYPERT_REMOTE);
			return dispose;
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
