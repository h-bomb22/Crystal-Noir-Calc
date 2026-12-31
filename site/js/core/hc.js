/*
 * The HC namespace. Every site script adds one part to it.
 *
 * Scripts are plain files with no modules and no build step, so the site opens
 * from file:// as well as from a server. Under Node, test/load.js sets
 * globalThis.window before loading them, so the same files run in tests.
 */
(function (root) {
	"use strict";
	var HC = root.HC = root.HC || {};
	HC.version = 1;
})(typeof window !== "undefined" ? window : globalThis);
