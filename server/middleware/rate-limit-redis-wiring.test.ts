import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./rate-limit.ts", import.meta.url), "utf8");

test("auth account and refresh limiters use distinct Redis stores", () => {
  assert.match(source, /class LoginAccountStore extends RedisRateLimitStore/);
  assert.match(source, /new LoginAccountStore\(redisClient, .*http:login-account/);
  for (const prefix of ["http:auth-ip", "http:refresh-ip"]) {
    assert.match(source, new RegExp(`RedisRateLimitStore\\(redisClient, .*${prefix}`), prefix);
  }
  assert.match(source, /refreshIpWindowMs/);
  assert.match(source, /refreshIpLimit/);
});
