param(
  [int]$Port = 8788
)

$Root = Join-Path $PSScriptRoot "public"
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://localhost:$Port/")
$Listener.Start()
Write-Output "Fidan Berber Salonu yerel sunucu calisiyor: http://localhost:$Port/"

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".ico"  = "image/x-icon"
}

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $ReqPath = $Context.Request.Url.LocalPath
    if ($ReqPath -eq "/" -or [string]::IsNullOrWhiteSpace($ReqPath)) {
      $ReqPath = "/index.html"
    }

    $SafeRel = $ReqPath.TrimStart("/").Replace("/", [System.IO.Path]::DirectorySeparatorChar)
    $FilePath = [System.IO.Path]::GetFullPath((Join-Path $Root $SafeRel))

    if (-not $FilePath.StartsWith([System.IO.Path]::GetFullPath($Root), [System.StringComparison]::OrdinalIgnoreCase)) {
      $Context.Response.StatusCode = 403
      $Context.Response.Close()
      continue
    }

    if (Test-Path $FilePath -PathType Leaf) {
      $Ext = [System.IO.Path]::GetExtension($FilePath).ToLowerInvariant()
      $Context.Response.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
      $Bytes = [System.IO.File]::ReadAllBytes($FilePath)
      $Context.Response.StatusCode = 200
      $Context.Response.ContentLength64 = $Bytes.Length
      $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    } else {
      $Context.Response.StatusCode = 404
      $ErrBytes = [System.Text.Encoding]::UTF8.GetBytes('{"ok":false,"fallback":true,"error":"Static mode"}')
      $Context.Response.ContentType = "application/json; charset=utf-8"
      $Context.Response.ContentLength64 = $ErrBytes.Length
      $Context.Response.OutputStream.Write($ErrBytes, 0, $ErrBytes.Length)
    }
    $Context.Response.Close()
  }
} finally {
  $Listener.Stop()
}
