# Serves the calc in ..\site on http://localhost:<port> for this computer only.
# Needs nothing but the PowerShell that comes with Windows.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1 [-Port 8124] [-NoBrowser]
param([int]$Port = 8124, [switch]$NoBrowser)

$ErrorActionPreference = "Stop"
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\site"))
if (-not (Test-Path (Join-Path $root "index.html"))) {
	Write-Host "Could not find site\index.html next to this script's folder."
	exit 1
}

$types = @{
	".html" = "text/html; charset=utf-8"; ".js" = "text/javascript; charset=utf-8"
	".css" = "text/css; charset=utf-8"; ".json" = "application/json; charset=utf-8"
	".png" = "image/png"; ".svg" = "image/svg+xml"; ".ico" = "image/x-icon"
	".woff2" = "font/woff2"; ".txt" = "text/plain; charset=utf-8"; ".lua" = "text/plain; charset=utf-8"
}

# The same headers the hosted site sends (site\_headers), so it behaves the same here.
$headers = @{}
$hfile = Join-Path $root "_headers"
if (Test-Path $hfile) {
	foreach ($line in Get-Content $hfile) {
		if ($line -match "^\s+([A-Za-z-]+):\s*(.+)$") { $headers[$Matches[1]] = $Matches[2].Trim() }
	}
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try {
	$listener.Start()
} catch {
	Write-Host "Port $Port is busy or blocked. Close the other calc window, or run with -Port 8125."
	exit 1
}

$url = "http://localhost:$Port/"
Write-Host "Crystal Noir calc: $url"
Write-Host "Only this computer can open it. Close this window (or press Ctrl+C) to stop."
if (-not $NoBrowser) { Start-Process $url }

try {
	while ($listener.IsListening) {
		$task = $listener.GetContextAsync()
		while (-not $task.Wait(500)) { }
		$ctx = $task.Result
		$res = $ctx.Response
		try {
			$path = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
			if ($path.EndsWith("/")) { $path += "index.html" }
			$file = [System.IO.Path]::GetFullPath((Join-Path $root $path.TrimStart("/")))
			$status = 200
			if (-not $file.StartsWith($root + [System.IO.Path]::DirectorySeparatorChar) -or -not (Test-Path $file -PathType Leaf)) {
				$status = 404
				$file = Join-Path $root "404.html"
			}
			if ($ctx.Request.HttpMethod -ne "GET" -and $ctx.Request.HttpMethod -ne "HEAD") {
				$res.StatusCode = 405
			} else {
				$bytes = [System.IO.File]::ReadAllBytes($file)
				$ext = [System.IO.Path]::GetExtension($file).ToLower()
				$res.StatusCode = $status
				$res.ContentType = $(if ($types.ContainsKey($ext)) { $types[$ext] } else { "application/octet-stream" })
				foreach ($k in $headers.Keys) { $res.Headers[$k] = $headers[$k] }
				$res.Headers["Cache-Control"] = "no-cache"
				$res.ContentLength64 = $bytes.Length
				if ($ctx.Request.HttpMethod -eq "GET") { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
			}
		} catch {
			try { $res.StatusCode = 500 } catch { }
		} finally {
			$res.Close()
		}
	}
} finally {
	$listener.Stop()
}
