# 한국어 뉴스 문맥 수집 스크립트 (빌드 타임 전용, API 키 불필요)
#
#   ruby tools/collect_news.rb
#
# Google News RSS의 한국어판에서 각 주제어가 포함된 헤드라인을 모아
# data/news_contexts.js 로 저장합니다. 브라우저에서 실행되는 코드가 아니라
# GitHub Pages에 올릴 정적 데이터를 미리 만들어 두는 도구입니다.
#
# 주제어 목록은 '감성 단어 목록'이 아닙니다. 어떤 주제의 뉴스 문맥을
# 미리 모아 둘지 정하는 검색어일 뿐이고, 감성 판단은 전적으로 모델이 합니다.

require "rexml/document"
require "net/http"
require "uri"
require "json"
require "cgi"
require "time"

SEEDS = %w[
  사랑 행복 희망 평화 자유 정의 성공 감사 친절 용서 연대 신뢰 기부 봉사 보호 환경 교육 건강 가족 우정
  차별 혐오 분노 실패 절망 우울 불안 폭력 거짓 부패 비판 갈등 위기 전쟁 죽음 외로움 실업 재난 범죄 마약
  정치 경제 사회 문화 노동 청년 여성 이민 난민 인권 복지 의료
].freeze

LIMIT = 8
OUT = File.expand_path("../data/news_contexts.js", __dir__)

def fetch(url)
  uri = URI(url)
  Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 15, read_timeout: 25) do |http|
    request = Net::HTTP::Get.new(uri)
    request["User-Agent"] = "Recognize-Text corpus collector (educational artwork)"
    http.request(request)
  end
end

collected = {}
SEEDS.each do |word|
  url = "https://news.google.com/rss/search?q=#{CGI.escape(%("#{word}"))}&hl=ko&gl=KR&ceid=KR:ko"
  items = []
  seen = {}

  begin
    response = fetch(url)
    doc = REXML::Document.new(response.body)

    REXML::XPath.match(doc, "//item").each do |item|
      source = item.elements["source"]&.text.to_s.strip
      title = item.elements["title"]&.text.to_s.strip
      title = title.sub(/ - #{Regexp.escape(source)}\z/, "") unless source.empty?
      next unless title.include?(word)

      key = title.gsub(/[\s\p{P}]/, "")
      next if seen[key]
      seen[key] = true

      date = begin
        Time.rfc2822(item.elements["pubDate"].text.to_s).strftime("%Y-%m-%d")
      rescue StandardError
        nil
      end

      items << {
        "title" => title,
        "source" => source,
        "date" => date,
        "link" => item.elements["link"]&.text.to_s,
      }
      break if items.size >= LIMIT
    end

    collected[word] = items
    puts format("%-6s %d건", word, items.size)
  rescue StandardError => e
    collected[word] = []
    warn format("%-6s 실패: %s %s", word, e.class, e.message)
  end

  sleep 0.35
end

payload = {
  "collectedAt" => Time.now.utc.strftime("%Y-%m-%d"),
  "provider" => "Google News RSS (hl=ko&gl=KR&ceid=KR:ko)",
  "note" => "각 주제어로 검색한 한국어 뉴스 헤드라인의 빌드 시점 스냅샷입니다.",
  "words" => collected,
}

File.write(OUT, "window.NEWS_CONTEXTS = #{JSON.pretty_generate(payload)};\n")
puts "\n저장 완료: #{OUT}"
