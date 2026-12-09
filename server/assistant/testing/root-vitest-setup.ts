// Unit tests that mock OpenRouter must not inherit a developer's Codex CLI
// provider setting from .env. Provider-specific tests can override this value
// with vi.stubEnv.
process.env.ASSISTANT_PLANNER_PROVIDER = 'openrouter';
