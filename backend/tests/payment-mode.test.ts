import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const script = `import { gatewayMode, assertPaymentMode } from './dist/orders.js'; console.log(gatewayMode()); try { assertPaymentMode({ paymentMode:'test' }); console.log('test allowed') } catch { console.log('test refused') }`;
function mode(env) {
  return execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    env: {...process.env, JWT_ACCESS_SECRET: "fixture-secret-that-is-at-least-32-characters", NODE_ENV: "production", CLIENT_URL: "https://store.example", RAZORPAY_KEY_ID: "rzp_live_fixture", RAZORPAY_KEY_SECRET: "fixture", RAZORPAY_WEBHOOK_SECRET: "fixture", RAZORPAY_MODE: "live", ...env },
    encoding: "utf8",
  }).trim();
}
test("live payments require explicit production HTTPS configuration and matching keys", () => {
  assert.equal(mode({}), "live\ntest refused");
  assert.equal(mode({NODE_ENV:"test"}), "null\ntest refused");
  assert.equal(mode({CLIENT_URL:"http://store.example"}), "null\ntest refused");
  assert.equal(mode({RAZORPAY_MODE:"test"}), "null\ntest refused");
  assert.equal(mode({RAZORPAY_KEY_ID:"rzp_test_fixture", RAZORPAY_MODE:"test"}), "test\ntest allowed");
  assert.equal(mode({RAZORPAY_WEBHOOK_SECRET:""}), "null\ntest refused");
});
