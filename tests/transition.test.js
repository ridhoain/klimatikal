const test = require("node:test");
const assert = require("node:assert");
const { leavesPage } = require("../web/transition.js");

const here = new URL("https://klimatikal.com/en/analysis/?x=1");
const link = (href, extra = {}) => ({ href: new URL(href, here).href, target: "", hasAttribute: () => false, ...extra });
const click = (extra = {}) => ({ button: 0, defaultPrevented: false, ...extra });

test("a plain click on another page of the site leaves the page", () => {
  assert.equal(leavesPage(click(), link("/en/about-us/"), here), true);
  assert.equal(leavesPage(click(), link("/"), here), true);
});

test("new tabs, downloads, other sites and jumps within the page do not", () => {
  for (const [event, to] of [
    [click({ metaKey: true }), link("/")],
    [click({ button: 1 }), link("/")],
    [click({ defaultPrevented: true }), link("/")],
    [click(), link("/", { target: "_blank" })],
    [click(), link("/", { hasAttribute: (n) => n === "download" })],
    [click(), link("https://example.com/")],
    [click(), link("mailto:a@example.com")],
    [click(), link("/en/analysis/?x=1#method")],
    [click(), link("/product/skill-map/atlas.json")],
  ]) assert.equal(leavesPage(event, to, here), false, to.href);
  assert.equal(leavesPage(click(), null, here), false);
});
