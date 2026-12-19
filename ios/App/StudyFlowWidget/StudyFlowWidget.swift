import WidgetKit
import SwiftUI

struct PendingTask: Decodable { let id: Double; let title: String; let due: String }
struct StudySummary: Decodable { let workspaceId: String; let examDate: String; let pendingTasks: [PendingTask] }
struct StudyEntry: TimelineEntry { let date: Date; let summary: StudySummary? }
struct StudyProvider: TimelineProvider {
    func placeholder(in context: Context) -> StudyEntry { StudyEntry(date: Date(), summary: nil) }
    func getSnapshot(in context: Context, completion: @escaping (StudyEntry) -> Void) { completion(StudyEntry(date: Date(), summary: read())) }
    private func read() -> StudySummary? {
        guard let text = UserDefaults(suiteName: "group.com.studyflow.mobile")?.string(forKey: "summary"), let data = text.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(StudySummary.self, from: data)
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<StudyEntry>) -> Void) {
        let now = Date(), summary = read(), midnight = Calendar.current.startOfDay(for: now)
        var entries = [StudyEntry(date: now, summary: summary)]
        for offset in 1...14 { if let day = Calendar.current.date(byAdding: .day, value: offset, to: midnight) { entries.append(StudyEntry(date: day, summary: summary)) } }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}
struct StudyWidgetView: View {
    let entry: StudyEntry
    @Environment(\.widgetFamily) var family
    private let blue = Color(red: 0.21, green: 0.40, blue: 0.78)
    private var day: String { let format = DateFormatter(); format.dateFormat = "yyyy-MM-dd"; format.locale = Locale(identifier: "en_US_POSIX"); return format.string(from: entry.date) }
    private var countdown: String {
        let format = DateFormatter(); format.dateFormat = "yyyy-MM-dd"; format.locale = Locale(identifier: "en_US_POSIX"); format.isLenient = false
        guard let exam = format.date(from: entry.summary?.examDate ?? ""), let days = Calendar.current.dateComponents([.day], from: Calendar.current.startOfDay(for: entry.date), to: Calendar.current.startOfDay(for: exam)).day else { return "官方日期待公布" }
        return days > 0 ? "距考研 \(days) 天" : days == 0 ? "今天考试" : "考试已结束"
    }
    private var tasks: [PendingTask] { (entry.summary?.pendingTasks ?? []).filter { $0.due <= day } }
    private var url: URL? { var parts = URLComponents(); parts.scheme = "studyflow"; parts.host = "home"; parts.queryItems = [URLQueryItem(name: "workspaceId", value: entry.summary?.workspaceId ?? "guest")]; return parts.url }
    private var content: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("StudyFlow").font(.caption).foregroundStyle(.secondary)
            Text(countdown).font(.system(size: family == .accessoryRectangular ? 15 : 22, weight: .semibold)).foregroundStyle(blue).minimumScaleFactor(0.7).lineLimit(1)
            if family != .accessoryRectangular {
                if tasks.isEmpty { Text("暂无待办，打开安排学习").font(.caption).foregroundStyle(.secondary) }
                else { ForEach(Array(tasks.prefix(family == .systemSmall ? 2 : 3).enumerated()), id: \.offset) { _, task in Text("• \(task.title)").font(.subheadline).lineLimit(1) } }
                Spacer(minLength: 0)
                Text("任务来自上次保存 · 点击打开").font(.system(size: 9)).foregroundStyle(.secondary)
            }
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).widgetURL(url)
    }
    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) { content.containerBackground(.background, for: .widget) }
        else { content.padding(14).background(Color(.systemBackground)) }
    }
}
@main struct StudyFlowWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StudyFlowWidget", provider: StudyProvider()) { entry in StudyWidgetView(entry: entry) }
            .configurationDisplayName("学习任务与倒计时")
            .description("查看上次保存的学习任务和距离考研的天数")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}
