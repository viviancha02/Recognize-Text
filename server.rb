# 로컬 개발 서버 (Ruby 기본 기능만 사용)
#   실행:  ruby server.rb
#   접속:  http://localhost:5173
# index.html, style.css, sketch.js 가 바뀌면 브라우저를 자동으로 새로고침합니다.

require "webrick"

ROOT = __dir__
PORT = 5173
WATCH = %w[.html .css .js].freeze

def latest_mtime
  Dir.children(ROOT)
     .select { |f| WATCH.any? { |ext| f.end_with?(ext) } }
     .map { |f| File.mtime(File.join(ROOT, f)).to_f }
     .max || 0
end

# 모든 페이지에 자동 새로고침 스크립트를 끼워 넣습니다.
RELOAD = <<~HTML
  <script>
    let lastMtime = null;
    setInterval(async () => {
      try {
        const res = await fetch("/__mtime", { cache: "no-store" });
        const t = await res.text();
        if (lastMtime !== null && t !== lastMtime) location.reload();
        lastMtime = t;
      } catch (e) {}
    }, 400);
  </script>
HTML

server = WEBrick::HTTPServer.new(
  Port: PORT,
  BindAddress: "127.0.0.1",
  DocumentRoot: ROOT,
  AccessLog: [],
  Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN)
)

server.mount_proc "/__mtime" do |_req, res|
  res["Content-Type"] = "text/plain"
  res["Cache-Control"] = "no-store"
  res.body = format("%.6f", latest_mtime)
end

server.mount_proc "/" do |req, res|
  res["Cache-Control"] = "no-store"

  if req.path == "/" || req.path == "/index.html"
    html = File.read(File.join(ROOT, "index.html"))
    res["Content-Type"] = "text/html; charset=utf-8"
    res.body = html.sub("</body>", "#{RELOAD}</body>")
  else
    file = File.expand_path(req.path.sub(%r{\A/}, ""), ROOT)
    if file.start_with?(ROOT) && File.file?(file)
      res["Content-Type"] =
        case File.extname(file)
        when ".html" then "text/html; charset=utf-8"
        when ".js" then "application/javascript; charset=utf-8"
        when ".css" then "text/css; charset=utf-8"
        when ".json" then "application/json; charset=utf-8"
        when ".onnx" then "application/octet-stream"
        else "application/octet-stream"
        end
      res.body = File.binread(file)
    else
      res.status = 404
      res.body = "Not found"
    end
  end
end

trap("INT") { server.shutdown }
trap("TERM") { server.shutdown }

puts "Recognize-Text 서버 실행 중 → http://localhost:#{PORT}"
server.start
