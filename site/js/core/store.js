/*
 * Saved data, in this browser only. One localStorage entry holds everything
 * as JSON, so an export is a copy of it. Storage can be missing or full
 * (private windows, file:// in some browsers); then the site still works and
 * just forgets on reload.
 */
(function (HC) {
	"use strict";

	var KEY = "noir-site/v1";
	var cache = null;
	// Each name's JSON as this tab last loaded or wrote it, to tell what this
	// tab has changed (with set, or in place) from what another tab has.
	var base = {};

	function remember(data) {
		base = {};
		Object.keys(data).forEach(function (name) {
			base[name] = JSON.stringify(data[name]);
		});
	}

	function read() {
		if (cache) {
			return cache;
		}
		cache = {};
		try {
			var raw = window.localStorage && window.localStorage.getItem(KEY);
			if (raw) {
				cache = JSON.parse(raw) || {};
			}
		} catch (e) {
			cache = {};
		}
		remember(cache);
		return cache;
	}

	// One live update sets several names, and each write stringifies the
	// whole store, so they wait here and go out together.
	//
	// A write keeps what another tab saved since this one loaded. With the site
	// open twice, writing this tab's whole copy put back the other tab's older
	// values: a settings click in one tab undid the KOs the other had just
	// logged. So a name this tab has not changed since it loaded (by set, or by
	// changing the object in place) takes the stored value when that differs;
	// a name this tab changed keeps this tab's value, and its object.
	var WRITE_MS = 200;
	var waiting = null;

	function merged() {
		var raw = window.localStorage.getItem(KEY);
		var now = raw ? JSON.parse(raw) : null;
		if (!now || typeof now !== "object") {
			return;
		}
		Object.keys(now).forEach(function (name) {
			var mine = Object.prototype.hasOwnProperty.call(cache, name) ? JSON.stringify(cache[name]) : undefined;
			if (mine !== base[name]) {
				return;   // changed here: this tab's value goes out
			}
			if (JSON.stringify(now[name]) !== base[name]) {
				cache[name] = now[name];   // changed by another tab since this one loaded
			}
		});
	}

	function flush() {
		if (waiting !== null) {
			clearTimeout(waiting);
			waiting = null;
		}
		try {
			try {
				merged();
			} catch (e) {
				// unreadable stored copy: this tab's whole copy goes out, as before
			}
			window.localStorage.setItem(KEY, JSON.stringify(cache));
			remember(cache);
			return true;
		} catch (e2) {
			return false;
		}
	}

	function write() {
		if (waiting === null) {
			waiting = setTimeout(flush, WRITE_MS);
		}
	}

	function get(name, fallback) {
		var v = read()[name];
		return v === undefined ? fallback : v;
	}

	function set(name, value) {
		read()[name] = value;
		write();
	}

	// Settings are one object; set one field at a time.
	function setting(name, value) {
		var s = get("settings", {});
		if (value === undefined) {
			return s[name];
		}
		s[name] = value;
		set("settings", s);
		return value;
	}

	// A copy of everything, for a backup.
	function all() {
		return JSON.parse(JSON.stringify(read()));
	}

	// Swap in a whole saved set (a restore, or an empty one to erase).
	function replace(data) {
		cache = data && typeof data === "object" ? data : {};
		if (waiting !== null) {
			clearTimeout(waiting);
			waiting = null;
		}
		try {
			window.localStorage.setItem(KEY, JSON.stringify(cache));
			remember(cache);
			return true;
		} catch (e) {
			return false;
		}
	}

	function flushPending() {
		if (waiting !== null) {
			flush();
		}
	}

	// Another tab changed the data: drop the cache so the next read sees it.
	if (typeof window.addEventListener === "function") {
		window.addEventListener("storage", function (e) {
			if (e.key === KEY) {
				flushPending();
				cache = null;
			}
		});
		window.addEventListener("pagehide", flushPending);
	}
	if (typeof document !== "undefined" && document.addEventListener) {
		document.addEventListener("visibilitychange", flushPending);
	}

	HC.store = { KEY: KEY, get: get, set: set, setting: setting, all: all, replace: replace, flush: flushPending };
})(window.HC);
