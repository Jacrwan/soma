import SomaKit
import SwiftUI

/// One course: its grade, how it's worked out, what's still needed, and every score.
struct CourseGradesView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    let key: String
    @State private var scoring: Scoring?
    @State private var grading: Grading?
    @State private var asking = false
    private struct Scoring: Identifiable { var id: String; var item: CourseGrade.Item? }

    var body: some View {
        ScrollView {
            if let c = model.work.grades?.first(where: { $0.key == key }) {
                VStack(alignment: .leading, spacing: 26) {
                    top(c)
                    if let words = model.work.problem { Problem(words: words) }
                    if !c.categories.isEmpty { needs(c); how(c) }
                    else { VStack(alignment: .leading, spacing: 10) { Text("How is it graded?").font(.dm(17, .semibold)); Text("Tell Soma once, and every score adds up to one grade.").font(.dm(15)).foregroundStyle(Color(palette.secondary)); Button("Set up grading") { asking = true }.buttonStyle(SolidButton()) }.padding(16).frame(maxWidth: .infinity, alignment: .leading).modifier(Surface()) }
                    scores(c)
                }
                .padding(.horizontal, 16).padding(.vertical, 18)
                .sheet(item: $scoring) { ScoreSheet(course: c, item: $0.item) }
                .sheet(isPresented: $asking) { GradingSetup(course: c) }
            }
        }
        .background(Color(palette.background).ignoresSafeArea())
        .navigationTitle(model.work.grades?.first { $0.key == key }.map { $0.code.isEmpty ? $0.title : $0.code } ?? "").navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .primaryAction) { if let c = model.work.grades?.first(where: { $0.key == key }) { Button { Task { await model.work.star(c) } } label: { Image(systemName: c.starred ? "star.fill" : "star") }.accessibilityLabel(c.starred ? "Unstar" : "Star") } } }
    }

    private func top(_ c: CourseGrade) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 9) { Dot(color: c.color); Text(c.title).font(.dm(16, .medium)).foregroundStyle(Color(palette.secondary)) }
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(c.big ?? "No grade yet").font(.dm(c.big == nil ? 28 : 52, .semibold, relativeTo: .largeTitle)).tracking(-1.2).monospacedDigit()
                if let small = c.small { Text(small).font(.dm(20, .medium, relativeTo: .title3)).monospacedDigit().foregroundStyle(Color(palette.secondary)) }
            }
            .accessibilityElement(children: .combine)
            if c.big != nil { Meter(share: (c.percent ?? 0) / 100, color: Color(hex: c.color), height: 8) }
            ForEach(c.notes, id: \.self) { Text($0).font(.dm(14)).foregroundStyle(Color(palette.secondary)) }
        }
        .padding(.horizontal, 4)
    }

    @ViewBuilder private func needs(_ c: CourseGrade) -> some View {
        if !c.needs.isEmpty {
            Group2("What it takes", note: "On average, on what isn’t graded yet: \(c.ungraded.joined(separator: ", ")).") {
                ForEach(c.needs, id: \.letter) { n in
                    if n.letter != c.needs.first?.letter { Line() }
                    HStack { Text("For \(["A", "F"].contains(String(n.letter.prefix(1))) ? "an" : "a") \(n.letter)").font(.dm(16)); Spacer(); Text(n.percent > 100 ? "Out of reach" : n.percent == 0 ? "Already there" : "\(Int(n.percent))%").font(.dm(16, .semibold)).monospacedDigit().foregroundStyle(Color(n.percent > 100 ? palette.muted : palette.text)) }.padding(.horizontal, 16).frame(minHeight: 48)
                }
            }
        }
    }

    private func how(_ c: CourseGrade) -> some View {
        Group2(title: "How it’s graded", note: c.scale.isEmpty ? nil : "Letters: \(c.scale.map { "\($0.letter) from \($0.min.formatted(.number.grouping(.never)))" }.joined(separator: ", "))\(c.points ? " points" : "")") {
            Button("Edit") { asking = true }.buttonStyle(TextButton())
        } rows: {
            ForEach(c.categories) { k in
                if k.id != c.categories.first?.id { Line() }
                VStack(alignment: .leading, spacing: 7) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(k.name).font(.dm(16, .medium)); Text("\(k.amount.formatted(.number.grouping(.never)))\(c.points ? " pts" : "%")").font(.dm(14)).foregroundStyle(Color(palette.muted)); Spacer(minLength: 8)
                        if let p = k.percent { Text("\(p.formatted(.number.precision(.fractionLength(0...2))))%").font(.dm(16, .semibold)).monospacedDigit() }
                    }
                    Meter(share: (k.percent ?? 0) / 100, color: Color(hex: c.color), height: 5)
                    Text([k.detail, k.covers].filter { !$0.isEmpty }.joined(separator: " · ")).font(.dm(13)).foregroundStyle(Color(palette.secondary))
                }
                .padding(.horizontal, 16).padding(.vertical, 12).accessibilityElement(children: .combine)
            }
        }
    }

    private func scores(_ c: CourseGrade) -> some View {
        Group2(title: "Scores", note: c.items.isEmpty ? "Canvas scores come in with the Soma extension on a computer. You can type any score in here." : nil) {
            Button { scoring = Scoring(id: "new", item: nil) } label: { Label("Add a score", systemImage: "plus") }.buttonStyle(TextButton())
        } rows: {
            if c.items.isEmpty { Text("No scores yet").font(.dm(15)).foregroundStyle(Color(palette.secondary)).padding(.horizontal, 16).frame(maxWidth: .infinity, minHeight: 54, alignment: .leading) }
            ForEach(c.items) { i in
                if i.id != c.items.first?.id { Line() }
                Button { scoring = Scoring(id: i.key, item: i) } label: {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(i.name).font(.dm(16)).multilineTextAlignment(.leading).lineLimit(2)
                            Text([c.categories.isEmpty ? nil : c.categories.first { $0.id == i.categoryId }?.name ?? "Not counted", i.late ? "Late" : nil, i.mine ? "Typed in" : nil, i.due.map { $0.formatted(.dateTime.month(.abbreviated).day()) }].compactMap { $0 }.joined(separator: " · ")).font(.dm(13)).foregroundStyle(Color(palette.secondary))
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        VStack(alignment: .trailing, spacing: 1) {
                            Text(i.percent ?? i.grade ?? i.score).font(.dm(16, .semibold)).monospacedDigit().foregroundStyle(Color(i.low ? palette.danger : palette.text))
                            if let max = i.max { Text("\(i.score) of \(max)").font(.dm(12)).monospacedDigit().foregroundStyle(Color(palette.muted)) }
                        }
                    }
                    .padding(.horizontal, 16).padding(.vertical, 10).frame(minHeight: 54).contentShape(.rect)
                }
                .buttonStyle(RowPress()).disabled(!i.mine && c.categories.isEmpty)
            }
        }
    }
}

/// A score they type in, or where a score from Canvas counts.
private struct ScoreSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let course: CourseGrade, item: CourseGrade.Item?
    @State private var name = ""
    @State private var score = ""
    @State private var max = "100"
    @State private var category: String?
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var naming: Bool
    private var typed: Bool { item?.mine ?? true }
    private var number: (Double, Double)? { let n = { (s: String) in Double(s.replacingOccurrences(of: ",", with: ".")) }; return n(score).flatMap { a in n(max).map { (a, $0) } } }

    var body: some View {
        SheetFrame(title: item == nil ? "New score" : typed ? "Score" : "Where it counts", act: ("Save", !name.isEmpty && (!typed || number != nil), busy, save)) {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let problem { Problem(words: problem) }
                    if typed {
                        Labeled(title: "Name") { TextField("Midterm 1", text: $name).focused($naming).modifier(InputBox(on: naming)) }
                        Labeled(title: "Score") { HStack(spacing: 10) { TextField("87", text: $score).keyboardType(.decimalPad).modifier(InputBox()).accessibilityLabel("Points earned"); Text("out of").foregroundStyle(Color(palette.secondary)); TextField("100", text: $max).keyboardType(.decimalPad).modifier(InputBox()).accessibilityLabel("Points possible") }.font(.dm(16)) }
                    } else if let item { Text(item.name).font(.dm(20, .semibold)); Text("\(item.from): \(item.score)\(item.max.map { " of \($0)" } ?? "")").font(.dm(15)).foregroundStyle(Color(palette.secondary)) }
                    if !course.categories.isEmpty {
                        Group2("Counts in") {
                            ForEach(course.categories) { c in Button { category = c.id } label: { Row(title: c.name) { EmptyView() } tail: { Tick(on: category == c.id) } }.buttonStyle(RowPress()).accessibilityAddTraits(category == c.id ? [.isSelected] : []); Line() }
                            Button { category = nil } label: { Row(title: "Nothing: don’t count it") { EmptyView() } tail: { Tick(on: category == nil) } }.buttonStyle(RowPress())
                        }
                    }
                    if typed, let item { Button("Delete this score") { Task { problem = await model.work.grade(.init(do: "removeScore", key: course.key, id: String(item.key.dropFirst(7)))); if problem == nil { dismiss() } } }.buttonStyle(TextButton(danger: true)) }
                }
                .padding(20)
            }
        }
        .presentationDetents([.medium, .large])
        .onAppear { if let item { name = item.name; score = item.score; max = item.max ?? "100"; category = item.categoryId } else { naming = true } }
    }
    private func save() {
        busy = true
        Task {
            if typed { problem = await model.work.grade(.init(do: "score", key: course.key, id: item.map { String($0.key.dropFirst(7)) }, name: name, score: number?.0, max: number?.1, categoryId: category ?? (course.categories.isEmpty ? nil : "none"))) }
            else { problem = await model.work.grade(.init(do: "category", key: course.key, categoryId: category, item: item?.key)) }
            busy = false; if problem == nil { dismiss() }
        }
    }
}

/// How a course is graded: read from its syllabus, taken from Canvas, or typed in, and always checked by the student before it's saved.
private struct GradingSetup: View {
    @Environment(AppModel.self) private var model
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    let course: CourseGrade
    @State private var grading: Grading?
    @State private var papers: [WorkModel.Paper] = []
    @State private var pasted = ""
    @State private var scale = ""
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var typing: Bool
    var body: some View {
        SheetFrame(title: "How it’s graded", act: grading == nil ? nil : (name: "Save", on: true, busy: busy, run: { save() })) {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if let problem { Problem(words: problem) }
                    if grading == nil { ways } else { editor }
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .task { await begin() }
    }
    private func begin() async {
        if !course.categories.isEmpty {
            let rows = course.categories.map { Grading.Row(id: $0.id, name: $0.name, covers: $0.covers, amount: $0.amount, drop: $0.drop) }
            grading = Grading(points: course.points, categories: rows, scale: course.scale); scale = Grading.text(course.scale)
        }
        papers = await model.work.syllabi(course.key)
    }

    @ViewBuilder private var ways: some View {
        if busy { HStack(spacing: 12) { ProgressView(); Text("Reading how it’s graded…").font(.dm(16)) }.padding(.vertical, 20) }
        else {
            if !papers.isEmpty { Group2("Read it from a syllabus") { ForEach(papers) { p in if p.id != papers.first?.id { Line() }; Button { read(.init(document: p.id)) } label: { Row(title: p.name) { Image(systemName: "doc.text").foregroundStyle(Color(palette.accent)) } tail: { Chevron() } }.buttonStyle(RowPress()) } } }
            Labeled(title: "Paste the grading part of the syllabus") {
                TextField("Homework 20%, labs 10%, midterm 30%, final 40%…", text: $pasted, axis: .vertical).lineLimit(4...10).focused($typing).modifier(InputBox(on: typing))
                Button("Read it") { typing = false; read(.init(text: pasted)) }.buttonStyle(SolidButton()).disabled(pasted.trimmingCharacters(in: .whitespacesAndNewlines).count < 8)
            }
            VStack(alignment: .leading, spacing: 0) {
                if course.canvasWeights { Button("Use Canvas’s weights") { read(.init(canvas: true)) }.buttonStyle(TextButton()) }
                Button("Type it in yourself") { grading = Grading(categories: [.init()]) }.buttonStyle(TextButton())
            }
        }
    }
    private func read(_ from: WorkModel.From) {
        busy = true; problem = nil
        Task { do { let g = try await model.work.grading(course.key, from: from); scale = Grading.text(g.scale); grading = g } catch { problem = (error as? SomaError ?? .failed("")).errorDescription }; busy = false }
    }

    private var g: Binding<Grading> { Binding(get: { grading ?? Grading() }, set: { grading = $0 }) }
    private var total: Double { (grading?.categories ?? []).reduce(0) { $0 + $1.amount } }
    @ViewBuilder private var editor: some View {
        Picker("Graded by", selection: g.points) { Text("Weights").tag(false); Text("Total points").tag(true) }.pickerStyle(.segmented)
        VStack(alignment: .leading, spacing: 8) {
            VStack(spacing: 0) {
                ForEach(g.categories) { $k in
                    if k.id != g.wrappedValue.categories.first?.id { Line() }
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 8) {
                            TextField("Homework", text: $k.name).font(.dm(16, .medium)).accessibilityLabel("Category name")
                            TextField("0", value: $k.amount, format: .number.grouping(.never)).keyboardType(.decimalPad).multilineTextAlignment(.trailing).font(.dm(16, .semibold)).monospacedDigit().frame(width: 64).accessibilityLabel(g.wrappedValue.points ? "Points" : "Weight in percent")
                            Text(g.wrappedValue.points ? "pts" : "%").font(.dm(14)).foregroundStyle(Color(palette.muted))
                            Button { grading?.categories.removeAll { $0.id == k.id } } label: { Image(systemName: "xmark").font(.system(size: 12, weight: .semibold)).foregroundStyle(Color(palette.muted)).frame(width: 36, height: 44) }.buttonStyle(.plain).accessibilityLabel("Remove \(k.name)")
                        }
                        HStack(spacing: 8) {
                            TextField("What counts, if you want", text: $k.covers).font(.dm(14)).foregroundStyle(Color(palette.secondary))
                            Menu { ForEach(0...6, id: \.self) { n in Button(n == 0 ? "Drop none" : "Drop the lowest \(n)") { k.drop = n } } } label: { Text(k.drop == 0 ? "Drop none" : "Drops \(k.drop)").font(.dm(14, .medium)).foregroundStyle(Color(palette.accent)).frame(minHeight: 40) }
                        }
                    }
                    .padding(.leading, 16).padding(.trailing, 6).padding(.vertical, 4)
                }
            }
            .modifier(Surface())
            HStack { Button { grading?.categories.append(.init()) } label: { Label("Add a category", systemImage: "plus") }.buttonStyle(TextButton()); Spacer(); Text(g.wrappedValue.points ? "\(total.formatted(.number.grouping(.never))) points in all" : "Adds up to \(total.formatted(.number.precision(.fractionLength(0...2))))%").font(.dm(14)).foregroundStyle(Color(!g.wrappedValue.points && total != 100 ? palette.danger : palette.secondary)) }.padding(.horizontal, 4)
        }
        Labeled(title: "Letter grades, if you know them", note: "Like A 93, A- 90, B+ 87") { TextField(g.wrappedValue.points ? "A 285, A- 270, B+ 250" : "A 93, A- 90, B+ 87, B 83", text: $scale).autocorrectionDisabled().textInputAutocapitalization(.characters).modifier(InputBox()) }
        Button("Read it from the syllabus again") { grading = nil }.buttonStyle(TextButton())
    }
    private func save() {
        guard let g = grading else { return }
        busy = true
        Task { problem = await model.work.grade(.init(do: "grading", key: course.key, points: g.points, categories: g.categories, scale: Grading.scale(from: scale))); busy = false; if problem == nil { Tap.good(); dismiss() } }
    }
}
