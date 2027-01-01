import QuartzCore
import UIKit
import WallCore

/// Where the board looks: a point of the wall is on the screen at x + X·z, y + Y·z.
struct Camera: Equatable {
    var x: Double, y: Double, z: Double
    func screen(_ p: Point) -> CGPoint { CGPoint(x: x + p.x * z, y: y + p.y * z) }
    func screen(_ b: Box) -> CGRect { CGRect(x: x + b.x * z, y: y + b.y * z, width: b.w * z, height: b.h * z) }
    func wall(_ p: CGPoint) -> Point { Point(x: (p.x - x) / z, y: (p.y - y) / z) }
    /// The same view from inside a wall that is shown through a lens, and back.
    func into(_ l: Lens) -> Camera { Camera(x: x + z * l.x, y: y + z * l.y, z: z * l.m) }
    func out(_ l: Lens) -> Camera { Camera(x: x - z / l.m * l.x, y: y - z / l.m * l.y, z: z / l.m) }
}

/// The wall on the screen: what is seen of it, moving around it, and changing it with the fingers or a pencil.
///
/// A drawing of the wall, larger than the screen, is made on another thread as often as it can be; in between, the one there is
/// moves and stretches with the fingers, so that no wall is too large to be smooth. What is being moved lies above it in layers
/// of its own.
final class BoardView: UIView, UIGestureRecognizerDelegate, UITextViewDelegate, UIDropInteractionDelegate,
    UIPencilInteractionDelegate
{
    private let desk: Desk
    private var store: Store { desk.store }
    private(set) var cam = Camera(x: 0, y: 0, z: 1)
    /// Room the controls take, so that what is shown fits beside them.
    var room = UIEdgeInsets(top: 100, left: 16, bottom: 110, right: 16)

    private static let zooms = (least: 0.03, most: 6.0)

    private let base = CALayer()
    /// The lines that end at what is being moved.
    /// The lines that end at what moves, one layer each.
    private let strings = CALayer()
    private let lifted = CALayer()
    private let rings = CAShapeLayer(), draft = CAShapeLayer(), fillDraft = CAShapeLayer()
    private let sizer = CAShapeLayer(), liner = CAShapeLayer()
    private var colours: Colours
    private let queue = DispatchQueue(label: "board", qos: .userInteractive)

    private var scene = Sight()
    private var sceneAt: (version: Int, wall: String) = (-1, "")
    private var painted: (cam: Camera, margin: Double)?
    private var painting = false
    private var dirty = true
    private var slow = false
    /// Goes up when the wall shown is another one: a drawing of the one before comes too late.
    private var era = 0

    private enum Drag {
        case camera
        case move(from: Point, cards: [Card], others: [Box])
        case size(Card, from: Point)
        case line(from: Card, to: Point, over: Card?)
        case lasso(from: Point, keep: Set<String>)
        case pen([Point])
        case rub(Set<String>)
    }
    private var drag: Drag?
    /// Where cards are shown while they move, instead of where they are.
    private var shown: [String: Box] = [:]
    /// Where the cards of a column are on their way to, to make room for the one that is held or written, and are now.
    private var aims: [String: Box] = [:]
    private var around: [String: Box] = [:]
    /// The places in a column for what is held over it.
    private var slots: [Box] = []
    /// What is held, as it would be if it were let go.
    private var lands: [Card] = []
    /// A pencil was seen: from then on, a finger moves the wall while one draws.
    private var hasPencil = false
    private var isPencil = false
    private var target: Card?
    private var finger = CGPoint.zero
    private var snapped = (x: false, y: false)

    private var link: CADisplayLink?
    private enum Motion {
        case glide(velocity: CGPoint)
        case flight(from: Camera, to: Camera, start: CFTimeInterval, lasts: Double, then: () -> Void)
        case cards([(String, Box, Box)], start: CFTimeInterval, lasts: Double)
    }
    private var motion: Motion?
    private var lastEmptyTap = (at: 0.0, p: CGPoint.zero)

    private var field: UITextView?
    private var fieldCard: Card?
    private var before: Camera?
    private var keyboard = 0.0

    private let pan = UIPanGestureRecognizer(), press = UILongPressGestureRecognizer(), pencil = UIPanGestureRecognizer()

    init(_ desk: Desk) {
        self.desk = desk
        colours = Colours(.current)
        super.init(frame: .zero)
        desk.board = self
        clipsToBounds = true
        isMultipleTouchEnabled = true
        backgroundColor = Theme.wall
        base.anchorPoint = .zero
        lifted.anchorPoint = .zero
        base.contentsGravity = .resize
        for l in [base, strings, lifted, rings, fillDraft, draft, liner, sizer] { layer.addSublayer(l) }
        for l in [rings, draft] { l.fillColor = nil }
        (draft.lineCap, draft.lineJoin) = (.round, .round)
        for l in [sizer, liner] {
            l.isHidden = true
            l.lineWidth = 2
            l.path = CGPath(ellipseIn: CGRect(x: -8, y: -8, width: 16, height: 16), transform: nil)
            l.shadowOpacity = 0.18
            l.shadowRadius = 3
            l.shadowOffset = CGSize(width: 0, height: 1)
        }
        recolour()

        let pinch = UIPinchGestureRecognizer(target: self, action: #selector(pinched))
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
        pan.addTarget(self, action: #selector(panned))
        pan.maximumNumberOfTouches = 2
        pan.allowedScrollTypesMask = .all
        pan.allowedTouchTypes = [UITouch.TouchType.direct, .indirectPointer, .indirect].map { NSNumber(value: $0.rawValue) }
        press.addTarget(self, action: #selector(pressed))
        press.minimumPressDuration = 0.28
        // A pencil draws, wherever it is put down.
        pencil.addTarget(self, action: #selector(drawn))
        pencil.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.pencil.rawValue)]
        for r in [pinch, tap, pan, press, pencil] as [UIGestureRecognizer] {
            r.delegate = self
            addGestureRecognizer(r)
        }
        addInteraction(UIDropInteraction(delegate: self))
        let twice = UIPencilInteraction()
        twice.delegate = self
        addInteraction(twice)
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (v: BoardView, _) in v.recolour() }
        NotificationCenter.default.addObserver(self, selector: #selector(keys), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        // The system may close the app while it is away, with the words in an open field.
        NotificationCenter.default.addObserver(self, selector: #selector(away), name: UIApplication.willResignActiveNotification, object: nil)
        desk.session.pictures.onLoad[ObjectIdentifier(self)] = { [weak self] in self?.ask() }
    }
    @objc private func away() { finish() }
    required init?(coder: NSCoder) { fatalError() }

    /// The wall is no longer on the screen.
    func close() {
        finish()
        link?.invalidate()
        link = nil
        desk.session.pictures.onLoad[ObjectIdentifier(self)] = nil
    }

    private func recolour() {
        colours = Colours(traitCollection)
        rings.strokeColor = colours.accent
        rings.lineWidth = 2
        draft.strokeColor = colours.accent
        fillDraft.fillColor = colours.accent.copy(alpha: 0.1)
        for l in [sizer, liner] { (l.fillColor, l.strokeColor) = (colours.surface, colours.accent) }
        sizer.fillColor = colours.accent
        ask()
    }

    private var isFirst = true
    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.width > 0 else { return }
        if isFirst {
            isFirst = false
            look(fitting(content))
        }
        ask()
    }

    // MARK: What is there

    private var cards: [Card] { store.cardsOf(desk.wall) }
    private func box(_ c: Card) -> Box { shown[c.id] ?? around[c.id] ?? c.box }
    private var content: Box { WallCore.bounds(cards.map(\.box)) }

    private func sceneNow() -> Sight {
        if sceneAt != (store.version, desk.wall) {
            scene = Sight(store, desk.wall)
            sceneAt = (store.version, desk.wall)
        }
        return scene
    }

    /// The walls changed, here or elsewhere.
    func changed() {
        desk.changed()
        marked()
        ask()
        UIAccessibility.post(notification: .layoutChanged, argument: nil)
    }

    /// What is chosen changed.
    func marked() { quietly { mark() } }
    func show(_ found: Set<String>?) {
        ask()
        guard let found, !found.isEmpty else { return }
        let all = cards.filter { found.contains($0.id) && $0.type != .zone }.map(\.box)
        if !all.isEmpty { fly(fitting(WallCore.bounds(all), most: 1.1)) }
    }

    // MARK: Drawing

    private func quietly(_ what: () -> Void) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        what()
        CATransaction.commit()
    }

    private func ask() {
        dirty = true
        paint()
    }

    private func look(_ to: Camera) {
        cam = to
        quietly {
            place()
            mark()
            placeField()
        }
        ask()
        seen()
    }

    /// Puts the drawing there is where the camera looks now.
    private func place() {
        guard let painted else { return }
        let k = cam.z / painted.cam.z
        base.setAffineTransform(CGAffineTransform(scaleX: k, y: k))
        base.position = CGPoint(x: cam.x - (painted.cam.x + painted.margin) * k, y: cam.y - (painted.cam.y + painted.margin) * k)
        lifted.setAffineTransform(CGAffineTransform(scaleX: cam.z, y: cam.z))
        lifted.position = CGPoint(x: cam.x, y: cam.y)
    }

    private struct Job: @unchecked Sendable {
        var cam: Camera
        var size: CGSize
        var margin: Double
        var ratio: Double
        var scene: Sight
        var wall: String
        /// The cards drawn elsewhere for now: moved, or written.
        var hidden: Set<String>
        /// The card of which the picture is drawn and the words are not, as they are being written.
        var written: String?
        /// Those that make room, and the room.
        var around: [String: Box]
        var slots: [Box]
        /// The drawings that the rubber touched.
        var rubbed: Set<String>
        var found: Set<String>?
        var line: String?
        var colours: Colours
        var pictures: Pictures
    }

    private func paint() {
        guard dirty, !painting, bounds.width > 0, window != nil else { return }
        (dirty, painting) = (false, true)
        let isMoving = motion != nil || drag != nil || pan.state == .changed
        let margin = (min(bounds.width, bounds.height) * 0.3).rounded()
        let (w, h) = (bounds.width + 2 * margin, bounds.height + 2 * margin)
        // Not more pixels than there is memory for; fewer when this phone takes long and the fingers do not wait.
        var ratio = min(Double(traitCollection.displayScale), sqrt(9_000_000 / (w * h)))
        if isMoving, slow { ratio = min(ratio, 1.4) }
        var hidden = Set(shown.keys)
        if let c = fieldCard, c.picturePart == 0 { hidden.insert(c.id) }
        var rubbed = Set<String>()
        if case .rub(let ids) = drag { rubbed = ids }
        let job = Job(
            cam: cam, size: CGSize(width: w, height: h), margin: margin, ratio: ratio, scene: sceneNow(), wall: desk.wall, hidden: hidden,
            written: fieldCard?.id, around: around, slots: slots, rubbed: rubbed, found: desk.found, line: desk.line, colours: colours, pictures: desk.session.pictures)
        let era = era
        queue.async { [weak self] in
            let start = CACurrentMediaTime()
            let image = BoardView.draw(job)
            let took = CACurrentMediaTime() - start
            DispatchQueue.main.async {
                guard let self else { return }
                self.painting = false
                if isMoving || took > 0.03 { self.slow = took > 0.022 }
                if era == self.era, let image {
                    self.quietly {
                        self.base.contents = image
                        self.base.bounds = CGRect(origin: .zero, size: job.size)
                        self.painted = (job.cam, job.margin)
                        self.place()
                    }
                    // Once all rests, it is drawn as sharp as the screen is.
                    if isMoving, self.motion == nil, self.drag == nil, self.pan.state != .changed { self.dirty = true }
                } else {
                    self.dirty = true
                }
                self.paint()
            }
        }
    }

    private nonisolated static func draw(_ j: Job) -> CGImage? {
        guard let g = Painter.canvas(Int(j.size.width * j.ratio), Int(j.size.height * j.ratio)), var sheet = j.scene.sheets[j.wall] else { return nil }
        if !j.around.isEmpty { sheet.boxes = zip(sheet.cards, sheet.boxes).map { j.around[$0.id] ?? $1 } }
        g.setFillColor(j.colours.wall)
        g.fill(CGRect(x: 0, y: 0, width: g.width, height: g.height))
        g.scaleBy(x: j.ratio, y: j.ratio)
        g.translateBy(x: j.cam.x + j.margin, y: j.cam.y + j.margin)
        g.scaleBy(x: j.cam.z, y: j.cam.z)
        let seen = Box(
            x: -(j.cam.x + j.margin) / j.cam.z, y: -(j.cam.y + j.margin) / j.cam.z, w: j.size.width / j.cam.z, h: j.size.height / j.cam.z)
        let p = Painter(g: g, scale: j.cam.z * j.ratio, colours: j.colours, pictures: j.pictures, scene: j.scene)
        p.dots(seen, zoom: j.cam.z)
        func dim(_ on: Bool) { g.setAlpha(on ? 1 : 0.12) }
        func isFound(_ id: String) -> Bool { j.found?.contains(id) ?? true }
        for (c, r) in zip(sheet.cards, sheet.boxes) where c.type == .zone && !j.hidden.contains(c.id) && r.meets(seen) {
            dim(isFound(c.id))
            p.zone(c, r)
        }
        for r in j.slots {
            g.addPath(p.rounded(r, 10))
            g.setFillColor(j.colours.accent.copy(alpha: 0.14)!)
            g.fillPath()
        }
        if !sheet.lines.isEmpty {
            let boxes = Dictionary(zip(sheet.cards.map(\.id), sheet.boxes)) { a, _ in a }
            for l in sheet.lines where !j.hidden.contains(l.a) && !j.hidden.contains(l.b) {
                guard let a = boxes[l.a], let b = boxes[l.b], WallCore.bounds([a, b]).meets(seen) else { continue }
                dim(isFound(l.a) && isFound(l.b))
                p.line(l, a, b, on: l.id == j.line)
            }
        }
        for (c, r) in zip(sheet.cards, sheet.boxes) where c.type != .zone && !j.hidden.contains(c.id) && r.meets(seen) {
            dim(isFound(c.id) && !j.rubbed.contains(c.id))
            if c.id == j.written {
                var (c, r) = (c, r)
                r.h -= c.captionHeight
                (c.caption, c.text, c.url) = ("", c.hasPicture ? c.text : "", c.hasPicture ? c.url : "")
                p.card(c, r)
            } else {
                p.card(c, r)
            }
            if let n = j.scene.said[c.id] { p.said(n, r) }
        }
        return g.makeImage()
    }

    /// Draws the cards that move on layers of their own, to follow the finger without drawing the wall again.
    private func lift(_ cards: [Card], up: Bool) {
        lifted.sublayers = nil
        let ratio = min(cam.z * Double(traitCollection.displayScale), 4)
        let scene = sceneNow()
        quietly {
            for c in cards {
                let r = box(c), pad = c.type == .zone || c.type == .ink ? 4.0 : 1.0
                let k = min(ratio, 2400 / max(r.w, r.h))
                guard let g = Painter.canvas(Int((r.w + 2 * pad) * k), Int((r.h + 2 * pad) * k), opaque: false) else { continue }
                g.scaleBy(x: k, y: k)
                g.translateBy(x: pad - r.x, y: pad - r.y)
                Painter(g: g, scale: k, colours: colours, pictures: desk.session.pictures, scene: scene).card(c, r)
                let l = CALayer()
                l.name = c.id
                l.contents = g.makeImage()
                l.bounds = CGRect(x: 0, y: 0, width: r.w + 2 * pad, height: r.h + 2 * pad)
                l.position = CGPoint(r.middle)
                if up, c.type != .zone {
                    l.shadowOpacity = traitCollection.userInterfaceStyle == .dark ? 0.5 : 0.2
                    l.shadowRadius = 14
                    l.shadowOffset = CGSize(width: 0, height: 8)
                    l.shadowPath = CGPath(roundedRect: l.bounds.insetBy(dx: pad, dy: pad), cornerWidth: 10, cornerHeight: 10, transform: nil)
                }
                lifted.addSublayer(l)
            }
        }
    }

    private func settleLifted() {
        for l in lifted.sublayers ?? [] { if let id = l.name, let r = shown[id] { l.position = CGPoint(r.middle) } }
        // The lines that end at what moves.
        guard !shown.isEmpty else { return strings.sublayers = nil }
        var n = 0
        let all = Dictionary(cards.map { ($0.id, $0) }) { a, _ in a }
        for l in store.linesOf(desk.wall) where shown[l.a] != nil || shown[l.b] != nil {
            guard let a = all[l.a], let b = all[l.b] else { continue }
            if n == strings.sublayers?.count ?? 0 { strings.addSublayer(CAShapeLayer()) }
            guard let string = strings.sublayers?[n] as? CAShapeLayer else { continue }
            n += 1
            (string.fillColor, string.lineCap, string.lineWidth) = (nil, .round, 2.2 * cam.z)
            string.strokeColor = l.color.isEmpty ? colours.muted : colours.ink(l.color, "")
            let path = CGMutablePath(), way = wire(box(a), box(b), both: l.ends == "both", none: l.ends == "none")
            path.addPath(l.style == "dashed" ? way.line.copy(dashingWithPhase: 0, lengths: [7 * cam.z, 7 * cam.z]) : way.line)
            path.addPath(way.tips)
            string.path = path
        }
        while strings.sublayers?.count ?? 0 > n { strings.sublayers?.last?.removeFromSuperlayer() }
    }

    /// A line as it will be, and its arrows.
    private func wire(_ a: Box, _ b: Box, both: Bool = false, none: Bool = false) -> (line: CGPath, tips: CGPath) {
        let c = Curve(a, b), path = CGMutablePath(), tips = CGMutablePath()
        path.move(to: cam.screen(c.from))
        path.addCurve(to: cam.screen(c.to), control1: cam.screen(c.c1), control2: cam.screen(c.c2))
        let (cs, sn) = (cos(c.turn), sin(c.turn))
        func arrow(_ p: Point, _ k: Double) {
            for s in [1.0, -1.0] {
                tips.move(to: cam.screen(p))
                tips.addLine(to: cam.screen(Point(x: p.x - k * (cs * 10 - s * sn * 6), y: p.y - k * (sn * 10 + s * cs * 6))))
            }
        }
        if !none { arrow(c.to, 1) }
        if both { arrow(c.from, -1) }
        return (path, tips)
    }

    private func drop() {
        quietly {
            lifted.sublayers = nil
            strings.sublayers = nil
        }
    }

    /// The frames and handles of what is chosen.
    private func mark() {
        let chosen = desk.chosen
        let path = CGMutablePath()
        for c in chosen where c.id != fieldCard?.id {
            let r = cam.screen(box(c)).insetBy(dx: -2, dy: -2)
            let k = min((c.type == .zone ? 18 : 10) * cam.z + 2, r.width / 2, r.height / 2)
            path.addRoundedRect(in: r, cornerWidth: k, cornerHeight: k)
        }
        rings.path = path
        var isOne = chosen.count == 1 && fieldCard == nil && desk.found == nil
        if case .move = drag { isOne = false }
        // In a column a card is as wide as the column.
        sizer.isHidden = !isOne || chosen.first.map { !$0.type.isKnown || $0.locked || $0.type != .zone && columnOf(cards, $0) != nil } ?? true
        liner.isHidden = !isOne || chosen.first?.type == .zone
        if isOne, let c = chosen.first {
            let r = cam.screen(box(c))
            sizer.position = CGPoint(x: r.maxX, y: r.maxY)
            liner.position = CGPoint(x: r.maxX + 14, y: r.midY)
        }
    }

    // MARK: The camera

    var centre: Point { cam.wall(CGPoint(x: bounds.midX, y: (room.top + bounds.height - room.bottom) / 2)) }
    private var window_: Box {
        let p = cam.wall(.zero)
        return Box(x: p.x, y: p.y, w: bounds.width / cam.z, h: bounds.height / cam.z)
    }

    private var telling: Timer?
    /// Another part of the wall is seen: the others are told once it rests.
    private func seen() {
        telling?.invalidate()
        telling = Timer.scheduledTimer(withTimeInterval: 0.6, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, self.window != nil else { return }
                self.desk.session.look(at: self.desk.wall, self.window_)
            }
        }
    }

    private func fitting(_ r: Box, most: Double = 1, side: Double = 24) -> Camera {
        let (w, h) = (bounds.width, bounds.height)
        let free = h - room.top - room.bottom
        let z = clamp(min((w - 2 * side) / r.w, free / r.h), BoardView.zooms.least, most)
        return Camera(x: (w - r.w * z) / 2 - r.x * z, y: room.top + (free - r.h * z) / 2 - r.y * z, z: z)
    }

    func fit() { fly(fitting(content)) }

    /// Shows a card of this wall or of another.
    func visit(_ wall: String, card: String? = nil) {
        finish()
        let arrive = { [self] in
            if let c = card.flatMap(store.card), c.wall == desk.wall {
                fly(fitting(c.box, most: 1.3))
                desk.select([c.id])
            } else {
                fly(fitting(content))
            }
        }
        if wall == desk.wall { return arrive() }
        // Through its card, when it is on this wall.
        if let door = cards.first(where: { $0.type == .wall && $0.to == wall }), !store.cardsOf(wall).isEmpty, !UIAccessibility.isReduceMotionEnabled {
            fly(fitting(door.box, most: 9, side: 0), 0.42) { [self] in
                into(door)
                arrive()
            }
        } else {
            go(wall)
            look(fitting(content))
            arrive()
        }
    }

    /// Back to the wall around this one.
    func leave() -> Bool {
        guard let door = store.door(desk.wall), store.isOpen(door.wall) else { return false }
        finish()
        let small = cards.isEmpty ? nil : Lens(door.box, content)
        fly(fitting(content, most: max(cam.z * 0.8, 0.05)), 0.16) { [self] in
            if let small { out(door, small) } else {
                go(door.wall)
                look(fitting(content))
            }
            fly(fitting(content))
        }
        return true
    }

    private func go(_ wall: String, keep: Bool = false) {
        drop()
        (drag, motion, lastEmptyTap.at) = (nil, nil, 0)
        letGo()
        era += 1
        if !keep { painted = nil; quietly { base.contents = nil } }
        desk.went(wall)
    }

    private func into(_ door: Card) {
        let lens = Lens(door.box, WallCore.bounds(store.cardsOf(door.to).map(\.box)))
        if let p = painted { painted = (Camera(x: p.cam.x, y: p.cam.y, z: p.cam.z).into(lens), p.margin) }
        let to = cam.into(lens)
        go(door.to, keep: true)
        look(to)
    }
    private func out(_ door: Card, _ lens: Lens) {
        if let p = painted { painted = (p.cam.out(lens), p.margin) }
        let to = cam.out(lens)
        go(door.wall, keep: true)
        look(to)
    }

    /// Zoomed far enough into a wall's card, one is in that wall; far enough out of a wall, back in the one around it. The
    /// drawing does not jump: the card shows the wall itself, smaller.
    private func through() {
        guard desk.found == nil, drag == nil, field == nil else { return }
        let (w, h) = (bounds.width, bounds.height)
        let mid = cam.wall(CGPoint(x: w / 2, y: h / 2))
        for c in cards where c.type == .wall && c.box.holds(mid) && (c.w * cam.z > w * 0.96 || c.h * cam.z > h * 0.98) && !store.cardsOf(c.to).isEmpty {
            Haptic.select()
            return into(c)
        }
        guard let door = store.door(desk.wall), store.isOpen(door.wall), !cards.isEmpty else { return }
        let lens = Lens(door.box, content)
        if door.w * cam.z / lens.m < w * 0.6, door.h * cam.z / lens.m < h * 0.66 {
            Haptic.select()
            out(door, lens)
        }
    }

    private func zoom(at p: CGPoint, by: Double) {
        let z = clamp(cam.z * by, BoardView.zooms.least, BoardView.zooms.most), k = z / cam.z
        look(Camera(x: p.x - (p.x - cam.x) * k, y: p.y - (p.y - cam.y) * k, z: z))
    }

    /// Moves the window as little as it takes to see some cards.
    func reveal(_ ids: [String]) {
        let boxes = ids.compactMap(store.card).map(\.box)
        guard !boxes.isEmpty else { return }
        let r = cam.screen(WallCore.bounds(boxes))
        func over(_ from: Double, _ to: Double, _ a: Double, _ b: Double) -> Double { from < a ? a - from : to > b ? max(b - to, a - from) : 0 }
        let dx = over(r.minX, r.maxX, 20, bounds.width - 20), dy = over(r.minY, r.maxY, room.top, bounds.height - room.bottom)
        if dx != 0 || dy != 0 { fly(Camera(x: cam.x + dx, y: cam.y + dy, z: cam.z), 0.35) }
    }

    func fly(_ to: Camera, _ lasts: Double = 0.5, then: @escaping () -> Void = {}) {
        if UIAccessibility.isReduceMotionEnabled || window == nil {
            motion = nil
            look(to)
            return then()
        }
        move(.flight(from: cam, to: to, start: CACurrentMediaTime(), lasts: lasts, then: then))
    }

    /// Shows a change of places as a movement.
    func glide(_ lasts: Double = 0.48, _ change: () -> Void) {
        let was = Dictionary(cards.map { ($0.id, box($0)) }) { a, _ in a }
        change()
        letGo()
        let seen = window_.grown(200 / cam.z), all = cards
        let moved = Set(all.filter { was[$0.id] != nil && was[$0.id] != $0.box }.map(\.id))
        // What is in a section that moves is drawn above it, also when it stays.
        let within = Set(all.filter { $0.type == .zone && moved.contains($0.id) }.flatMap { inside($0, all).map(\.id) })
        let moves = all.compactMap { c -> (Card, Box, Box)? in
            guard let from = was[c.id], moved.contains(c.id) || within.contains(c.id), from.meets(seen) || c.box.meets(seen) else { return nil }
            return (c, from, c.box)
        }
        // Layers for more than this take longer to draw than the movement lasts.
        guard !moves.isEmpty, moves.count <= 220, !UIAccessibility.isReduceMotionEnabled else {
            land()
            return changed()
        }
        lift(moves.map(\.0), up: false)
        for (c, from, _) in moves { shown[c.id] = from }
        quietly { stretch(moves.map { ($0.0.id, $0.1, $0.2) }, 0) }
        move(.cards(moves.map { ($0.0.id, $0.1, $0.2) }, start: CACurrentMediaTime(), lasts: lasts))
        ask()
    }

    /// What was held or made room is where the wall says.
    private func letGo() { (shown, aims, around, slots, lands) = ([:], [:], [:], [], []) }

    /// Shows what the columns would be if these cards were as given: the others go there, and a place waits for these.
    private func makeRoom(_ now: [Card], atOnce: Bool = false) {
        slots = []
        let all = cards
        guard all.contains(where: \.isColumn) else { return }
        let held = Set(now.map(\.id)), isWhole = now.contains { $0.type == .zone }
        var next: [String: Box] = [:]
        for c in settled(all, now) {
            if !held.contains(c.id) { next[c.id] = c.box } else if atOnce { around[c.id] = c.box } else if !isWhole, field == nil { slots.append(c.box) }
        }
        // Those that made room before, and need not any more, go back.
        for c in all where aims[c.id] != nil && next[c.id] == nil && !held.contains(c.id) { next[c.id] = c.box }
        aims = next.filter { id, to in around[id] != nil || store.card(id)?.box != to }
        if atOnce { around.merge(aims) { _, b in b } }
        run()
        ask()
    }

    /// One frame of the way there.
    private func approach(_ dt: Double) {
        let k = UIAccessibility.isReduceMotionEnabled ? 1 : 1 - exp(-min(0.034, dt) / 0.055)
        func mix(_ a: Double, _ b: Double) -> Double { abs(b - a) < 0.4 ? b : a + (b - a) * k }
        var isMoving = false
        for (id, to) in aims {
            guard let from = around[id] ?? store.card(id)?.box, from != to else { continue }
            around[id] = Box(x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w), h: mix(from.h, to.h))
            isMoving = true
        }
        if isMoving { ask() }
    }

    private func stretch(_ moves: [(String, Box, Box)], _ e: Double) {
        func mix(_ a: Double, _ b: Double) -> Double { a + (b - a) * e }
        let layers = Dictionary((lifted.sublayers ?? []).map { ($0.name ?? "", $0) }) { a, _ in a }
        for (id, a, b) in moves {
            let r = Box(x: mix(a.x, b.x), y: mix(a.y, b.y), w: mix(a.w, b.w), h: mix(a.h, b.h))
            shown[id] = r
            guard let l = layers[id], b.w > 0, b.h > 0 else { continue }
            l.setAffineTransform(CGAffineTransform(scaleX: r.w / b.w, y: r.h / b.h))
        }
        settleLifted()
        mark()
    }

    private func move(_ m: Motion) {
        if case .cards = motion { drop(); letGo() }
        motion = m
        run()
    }
    /// Has `step` called at every frame, until nothing moves.
    private func run() {
        if link == nil {
            let l = CADisplayLink(target: Relay(self), selector: #selector(Relay.step))
            l.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
            l.add(to: .main, forMode: .common)
            link = l
        }
        link?.isPaused = false
    }
    /// The display link holds its target: this one does not hold the board.
    private final class Relay: NSObject {
        weak var board: BoardView?
        init(_ board: BoardView) { self.board = board }
        @MainActor @objc func step(_ link: CADisplayLink) { if let board { board.step(link) } else { link.invalidate() } }
    }

    /// Some of the wall stays on the screen: nobody gets lost beside it.
    private func inSight(_ c: Camera) -> Camera {
        if cards.isEmpty { return c }
        let r = c.screen(content), (w, h) = (bounds.width, bounds.height), edge = 120.0
        return Camera(
            x: c.x + clamp(0, edge - r.maxX, w - edge - r.minX), y: c.y + clamp(0, edge - r.maxY, h - edge - r.minY), z: c.z
        )
    }

    private func halt() {
        if case .cards = motion { drop(); letGo(); ask() }
        motion = nil
    }

    fileprivate func step(_ link: CADisplayLink) {
        let now = link.targetTimestamp, dt = link.targetTimestamp - link.timestamp
        switch motion {
        case .glide(var v):
            v.x *= pow(0.998, dt * 1000)
            v.y *= pow(0.998, dt * 1000)
            let to = Camera(x: cam.x + v.x * dt, y: cam.y + v.y * dt, z: cam.z), kept = inSight(to)
            if kept.x != to.x { v.x = 0 }
            if kept.y != to.y { v.y = 0 }
            motion = hypot(v.x, v.y) < 12 ? nil : .glide(velocity: v)
            look(kept)
        case .flight(let from, let to, let start, let lasts, let then):
            let p = clamp((now - start) / lasts, 0, 1)
            if p == 1 {
                motion = nil
                look(to)
                return then()
            }
            let e = p < 0.5 ? 4 * p * p * p : 1 - pow(-2 * p + 2, 3) / 2
            let (w, h) = (bounds.width, bounds.height)
            let a = from.wall(CGPoint(x: w / 2, y: h / 2)), b = to.wall(CGPoint(x: w / 2, y: h / 2))
            let z = from.z * pow(to.z / from.z, e)
            // As the scale goes, so the middle goes: what is flown to stays on its way straight.
            let k = abs(to.z / from.z - 1) < 0.01 ? e : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z)
            look(Camera(x: w / 2 - (a.x + (b.x - a.x) * k) * z, y: h / 2 - (a.y + (b.y - a.y) * k) * z, z: z))
        case .cards(let moves, let start, let lasts):
            let p = clamp((now - start) / lasts, 0, 1)
            quietly { stretch(moves, 1 - pow(1 - p, 4)) }
            if p == 1 {
                motion = nil
                land()
            }
        case nil:
            approach(dt)
            if drag == nil, !aims.contains(where: { around[$0.key] != $0.value }) { link.isPaused = true; return ask() }
            edge(dt)
        }
    }

    /// What was lifted is part of the wall again: its layers go once the wall is drawn with it.
    private func land() {
        letGo()
        dirty = true
        let layers = lifted.sublayers ?? []
        paint()
        queue.async { [weak self] in
            DispatchQueue.main.async {
                guard let self else { return }
                self.quietly {
                    for l in layers { l.removeFromSuperlayer() }
                    if self.shown.isEmpty { self.strings.sublayers = nil }
                    self.mark()
                }
            }
        }
    }

    // MARK: Fingers

    func gestureRecognizer(_ a: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith b: UIGestureRecognizer) -> Bool {
        (a is UIPinchGestureRecognizer && b === pan) || (a === pan && b is UIPinchGestureRecognizer)
    }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        if let field, touch.view?.isDescendant(of: field) == true { return false }
        if g is UITapGestureRecognizer { isPencil = touch.type == .pencil }
        return !(g === press && touch.type == .pencil)
    }

    /// The card under a point. A zone is taken by its title, or anywhere once it is chosen.
    private func cardAt(_ p: Point) -> Card? {
        cards.last { c in
            let r = box(c)
            guard r.holds(p) else { return false }
            if desk.selected.contains(c.id) { return true }
            // What a drawing goes around can be pressed.
            if c.type == .ink { return c.passes(p, reach: 14 / cam.z) }
            return c.type != .zone || p.y < r.y + Metrics.zoneTitle
        }
    }

    private func isOn(_ handle: CALayer, _ p: CGPoint) -> Bool { !handle.isHidden && hypot(handle.position.x - p.x, handle.position.y - p.y) < 24 }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        let p = g.location(in: self), w = cam.wall(p)
        halt()
        if field != nil { return finish() }
        if desk.pen {
            // A touch is a dot.
            if desk.ink.rubs || hasPencil && !isPencil { return }
            let dot = (0..<3).map { Point(x: w.x + Double($0) * 0.4, y: w.y) }
            if let id = store.draw(dot, color: desk.ink.color, stroke: desk.ink.stroke, on: desk.wall) { desk.drew(id) }
            return ask()
        }
        guard let c = cardAt(w) else {
            let now = CACurrentMediaTime()
            if now - lastEmptyTap.at < 0.4, hypot(p.x - lastEmptyTap.p.x, p.y - lastEmptyTap.p.y) < 24 {
                lastEmptyTap.at = 0
                return desk.write(.note, at: w)
            }
            lastEmptyTap = (now, p)
            let all = Dictionary(cards.map { ($0.id, $0.box) }) { a, _ in a }
            let l = lineAt(store.linesOf(desk.wall), { all[$0] }, w, within: 18 / cam.z)
            if l != nil { Haptic.select() }
            desk.select([], line: l?.id)
            return ask()
        }
        if let line = tickAt(c, w) {
            store.tick(c, line)
            return Haptic.tick()
        }
        if desk.selected == [c.id] {
            let r = box(c)
            if let url = c.link(at: Point(x: w.x - r.x, y: w.y - r.y)).flatMap(URL.init) { return UIApplication.shared.open(url) }
            return desk.enter(c)
        }
        Haptic.select()
        desk.select([c.id])
    }

    /// The line of the box under a point, in a note or a task.
    private func tickAt(_ c: Card, _ p: Point) -> Int? {
        guard c.type == .note || c.type == .task, cam.z > 0.4 else { return nil }
        let r = box(c), reach = max(14, 20 / cam.z)
        let lines = linesOf(c.words(day: Day.short), c.w - 2 * Metrics.pad.x, size: c.size)
        return lines.first { l in
            l.first && (l.style == .todo || l.style == .done)
                && abs(p.y - (r.y + c.wordsTop + l.y + l.height / 2)) < max(12, min(reach, 15))
                && p.x < r.x + Metrics.pad.x + 9 + reach
        }?.source
    }

    @objc private func pinched(_ g: UIPinchGestureRecognizer) {
        switch g.state {
        case .began:
            halt()
            finish()
            if let drag, case .camera = drag {} else { cancel() }
        case .changed where g.numberOfTouches > 1:
            zoom(at: g.location(in: self), by: g.scale)
            g.scale = 1
            drag = nil
            through()
        default: break
        }
    }

    @objc private func panned(_ g: UIPanGestureRecognizer) {
        let p = g.location(in: self)
        switch g.state {
        case .began:
            halt()
            let t = g.translation(in: self)
            let from = CGPoint(x: p.x - t.x, y: p.y - t.y)
            if field != nil { finish() }
            drag = begin(from, touches: g.numberOfTouches)
            finger = p
            if case .camera = drag {} else { run() }
        case .changed:
            finger = p
            if case .camera = drag ?? .camera {
                let t = g.translation(in: self)
                look(inSight(Camera(x: cam.x + t.x, y: cam.y + t.y, z: cam.z)))
                g.setTranslation(.zero, in: self)
            } else if g.numberOfTouches > 1 {
                cancel()
                drag = .camera
                g.setTranslation(.zero, in: self)
            } else {
                carry()
            }
        case .ended:
            if case .camera = drag ?? .camera {
                drag = nil
                let v = g.velocity(in: self)
                if hypot(v.x, v.y) > 80, !UIAccessibility.isReduceMotionEnabled { move(.glide(velocity: v)) } else { ask() }
            } else {
                carry()
                release()
            }
        case .cancelled, .failed: cancel()
        default: break
        }
    }

    private func begin(_ p: CGPoint, touches: Int) -> Drag {
        let w = cam.wall(p)
        if touches > 1 { return .camera }
        if desk.pen { return hasPencil ? .camera : desk.ink.rubs ? .rub(rubbed(w)) : .pen([w]) }
        if let c = desk.chosen.first {
            if isOn(sizer, p) { return .size(c, from: w) }
            if isOn(liner, p) { return .line(from: c, to: w, over: nil) }
        }
        // A finger moves the wall, and the cards it has chosen.
        if let c = cardAt(w), desk.selected.contains(c.id), !c.locked { return take(w) }
        return .camera
    }

    /// The drawings at a point, for the rubber.
    private func rubbed(_ p: Point, _ ids: Set<String> = []) -> Set<String> {
        ids.union(cards.filter { $0.type == .ink && !$0.locked && $0.box.grown(12).holds(p) && $0.passes(p, reach: 11 / cam.z) }.map(\.id))
    }

    private func take(_ w: Point) -> Drag {
        let mine = store.carried(desk.free, on: desk.wall).filter(\.type.isKnown)
        let ids = Set(mine.map(\.id)), seen = window_
        for c in mine { shown[c.id] = c.box }
        lift(mine, up: true)
        ask()
        return .move(from: w, cards: mine, others: cards.filter { !ids.contains($0.id) }.map(\.box).filter { $0.meets(seen) })
    }

    @objc private func pressed(_ g: UILongPressGestureRecognizer) {
        let p = g.location(in: self), w = cam.wall(p)
        switch g.state {
        case .began:
            halt()
            if field != nil { finish() }
            finger = p
            if let c = cardAt(w) {
                if !desk.selected.contains(c.id) { desk.select([c.id]) }
                Haptic.lift()
                if c.locked { return }
                drag = take(w)
            } else {
                Haptic.lift()
                drag = .lasso(from: w, keep: [])
                desk.select([])
            }
            run()
        case .changed:
            finger = p
            carry()
        case .ended:
            carry()
            release()
        case .cancelled, .failed: cancel()
        default: break
        }
    }

    @objc private func drawn(_ g: UIPanGestureRecognizer) {
        finger = g.location(in: self)
        switch g.state {
        case .began:
            halt()
            finish()
            hasPencil = true
            desk.pen = true
            let t = g.translation(in: self), w = cam.wall(CGPoint(x: finger.x - t.x, y: finger.y - t.y))
            drag = desk.ink.rubs ? .rub(rubbed(w)) : .pen([w])
        case .changed: carry()
        case .ended: release()
        default: cancel()
        }
    }

    /// Near the edge of the screen, what is carried takes the wall along.
    private func edge(_ dt: Double) {
        switch drag {
        case .move, .line, .lasso: break
        default: return
        }
        func push(_ v: Double, _ from: Double, _ to: Double) -> Double { v < from ? min(1, (from - v) / 40) : v > to ? -min(1, (v - to) / 40) : 0 }
        let dx = push(finger.x, 36, bounds.width - 36), dy = push(finger.y, room.top - 30, bounds.height - room.bottom + 50)
        guard dx != 0 || dy != 0 else { return }
        look(Camera(x: cam.x + dx * 620 * dt, y: cam.y + dy * 620 * dt, z: cam.z))
        carry()
    }

    private func carry() {
        let w = cam.wall(finger)
        quietly {
            switch drag {
            case .move(let from, let moving, let others): hold(moving, others, w.x - from.x, w.y - from.y, w)
            case .size(let c, let from) where c.type == .zone:
                let r = Store.resized(c, w.x - from.x, w.y - from.y)
                around[c.id] = r
                var n = c
                (n.w, n.h) = (r.w.rounded(), r.h)
                if c.isColumn { makeRoom([n], atOnce: true) }
                mark()
                ask()
            case .size(let c, let from):
                shown[c.id] = Store.resized(c, w.x - from.x, w.y - from.y)
                var n = c
                (n.w, n.h) = (shown[c.id]!.w.rounded(), c.h == 0 ? 0 : shown[c.id]!.h)
                if c.hasPicture, c.h != 0 { n.h = c.h * n.w / c.w }
                lift([n], up: false)
                settleLifted()
                mark()
                if lifted.sublayers?.count == 1, painted != nil { ask() }
            case .line(let from, _, _):
                let c = cardAt(w)
                let over = c.flatMap { $0.id != from.id && $0.type != .zone ? $0 : nil }
                if over?.id != target?.id, over != nil { Haptic.select() }
                target = over
                drag = .line(from: from, to: w, over: over)
                draft.lineWidth = 3 * cam.z
                let path = CGMutablePath()
                let way = wire(box(from), over.map(box) ?? Box(x: w.x, y: w.y, w: 0, h: 0))
                path.addPath(way.line)
                path.addPath(way.tips)
                if let over { path.addRoundedRect(in: cam.screen(box(over)), cornerWidth: 6, cornerHeight: 6) }
                draft.path = path
            case .lasso(let from, let keep):
                let r = Box(x: min(from.x, w.x), y: min(from.y, w.y), w: abs(from.x - w.x), h: abs(from.y - w.y))
                let path = CGPath(rect: cam.screen(r), transform: nil)
                (draft.path, fillDraft.path, draft.lineWidth) = (path, path, 1.4)
                let now = Set(cards.filter { !$0.locked && ($0.type == .zone ? r.holds($0.box) : r.meets($0.box)) }.map(\.id)).union(keep)
                if now != desk.selected { Haptic.select(); desk.select(now) }
            case .pen(var points):
                if let last = points.last, last.distance(to: w) > 1 / cam.z { points.append(w) }
                drag = .pen(points)
                draft.strokeColor = colours.ink(desk.ink.color, desk.ink.stroke)
                draft.lineWidth = Ink.width(desk.ink.stroke) * cam.z
                let path = CGMutablePath()
                path.addPath(SVGPath.read(smooth(points.map { Point(x: cam.screen($0).x, y: cam.screen($0).y) })))
                draft.path = path
            case .rub(let ids):
                let now = rubbed(w, ids)
                if now.count > ids.count { Haptic.tick() }
                drag = .rub(now)
                ask()
            default: break
            }
        }
    }

    private func hold(_ moving: [Card], _ others: [Box], _ dx: Double, _ dy: Double, _ w: Point) {
        var (dx, dy) = (dx, dy)
        var guides: [Guide] = []
        // Over the card of a wall, they go into it.
        let ids = Set(moving.map(\.id))
        let door = cards.last { $0.type == .wall && !ids.contains($0.id) && $0.box.holds(w) }
        if door?.id != target?.id { if door != nil { Haptic.lift() }; target = door }
        let into = door == nil ? store.column(under: moving, at: w, on: desk.wall) : nil
        if door == nil, into == nil, cam.z > 0.2 {
            let s = snap(WallCore.bounds(moving.map(\.box)).moved(dx, dy), others, reach: 7 / cam.z)
            (dx, dy, guides) = (dx + s.dx, dy + s.dy, s.guides)
            let now = (x: guides.contains { $0.upright }, y: guides.contains { !$0.upright })
            if now.x && !snapped.x || now.y && !snapped.y { Haptic.select() }
            snapped = now
        }
        for c in moving { shown[c.id] = c.box.moved(dx, dy) }
        lands = store.held(moving, dx, dy, at: w, on: desk.wall)
        let had = !slots.isEmpty
        makeRoom(door == nil ? lands : [])
        if had != !slots.isEmpty { Haptic.select() }
        let path = CGMutablePath()
        for g in guides {
            path.move(to: cam.screen(g.upright ? Point(x: g.at, y: g.from) : Point(x: g.from, y: g.at)))
            path.addLine(to: cam.screen(g.upright ? Point(x: g.at, y: g.to) : Point(x: g.to, y: g.at)))
        }
        if let door { path.addRoundedRect(in: cam.screen(door.box).insetBy(dx: -3, dy: -3), cornerWidth: 12 * cam.z, cornerHeight: 12 * cam.z) }
        draft.lineWidth = door == nil ? 1.4 : 3
        draft.path = path
        lifted.opacity = door == nil ? 1 : 0.6
        settleLifted()
        mark()
    }

    private func clean() {
        quietly {
            draft.path = nil
            fillDraft.path = nil
            draft.strokeColor = colours.accent
            lifted.opacity = 1
        }
        (drag, target) = (nil, nil)
    }

    private func cancel() {
        clean()
        letGo()
        drop()
        marked()
        ask()
    }

    private func release() {
        let (was, moved, door, lands) = (drag, shown.merging(around) { a, _ in a }, target, lands)
        clean()
        switch was {
        case .move(_, let cards, _):
            if let door {
                store.take(cards, from: desk.wall, to: door.to)
                desk.select([])
                Haptic.done()
            } else if cards.contains(where: { moved[$0.id] != $0.box }) {
                return glide(0.22) { store.drop(lands, on: desk.wall) }
            }
            land()
        case .size(let c, _):
            if let r = moved[c.id], r != c.box { store.resize(c, to: r) }
            land()
        case .line(let from, let to, let over):
            if let over {
                store.connect(from.id, over.id, on: desk.wall)
                Haptic.done()
            } else if !from.box.grown(40).holds(to) {
                // Let go over the wall, a new note is at the end of the line.
                let id = store.place([["type": .string("note")]], on: desk.wall, near: Point(x: to.x + 130, y: to.y), exactly: true)[0]
                store.edit(join: true) { [wall = desk.wall] d in
                    d.add(.line, ["wall": .string(wall), "a": .string(from.id), "b": .string(id), "gone": .bool(false)])
                }
                desk.begin(id, fresh: true)
            }
        case .pen(let points):
            if let id = store.draw(thinned(points, apart: 1.5 / cam.z), color: desk.ink.color, stroke: desk.ink.stroke, on: desk.wall) { desk.drew(id) }
        case .rub(let ids) where !ids.isEmpty: store.remove(ids.compactMap(store.card))
        default: break
        }
        marked()
        ask()
    }

    // MARK: Writing

    func write(_ id: String) {
        guard let c = store.card(id) else { return }
        finishField()
        halt()
        let f = UITextView()
        f.delegate = self
        f.text = store.words(of: c)
        f.backgroundColor = c.size == "big" ? .clear : c.hasPicture ? Theme.surface : Theme.papers[c.color] ?? Theme.surface
        f.textColor = Theme.text
        f.tintColor = Theme.accentText
        f.textContainer.lineFragmentPadding = 0
        f.isScrollEnabled = false
        f.layer.cornerRadius = 10
        f.layer.cornerCurve = .continuous
        f.accessibilityLabel = String(localized: "Words of the card")
        if c.type == .task || c.hasPicture { f.returnKeyType = .done }
        if c.type == .note { f.inputAccessoryView = Keys(f) { [weak self] in self?.finish() } }
        (field, fieldCard) = (f, c)
        addSubview(f)
        // Close enough to read what one writes, above the keyboard.
        before = cam.z < 0.6 ? cam : nil
        let z = c.size == "big" ? clamp((bounds.width - 40) / c.w, 0.3, 1) : clamp(cam.z, 1, max(1, min(1.25, (bounds.width - 24) / c.w)))
        restyle()
        // Of a picture, one sees the end, where its words go.
        let top = max(c.y, c.y + c.picturePart - 180 / z)
        fly(Camera(x: max(12, (bounds.width - c.w * z) / 2) - c.x * z, y: room.top + 12 - top * z, z: z), 0.3)
        f.becomeFirstResponder()
        f.selectedRange = NSRange(location: (f.text as NSString).length, length: 0)
        marked()
        ask()
    }

    private func placeField() {
        guard let f = field, let c = fieldCard else { return }
        var r = cam.screen(c.box)
        r.origin.y += c.picturePart * cam.z
        let pad = c.hasPicture ? Metrics.caption : Metrics.pad
        f.textContainerInset = UIEdgeInsets(top: pad.y * cam.z, left: pad.x * cam.z, bottom: pad.y * cam.z, right: pad.x * cam.z)
        let h = f.sizeThatFits(CGSize(width: r.width, height: .greatestFiniteMagnitude)).height
        // Longer than what is free above the keyboard, it scrolls.
        let free = max(120, bounds.height - keyboard - r.minY - 12)
        f.isScrollEnabled = h > free
        f.frame = CGRect(x: r.minX, y: r.minY, width: r.width, height: min(max(h, (c.hasPicture ? 37 : 44) * cam.z), free))
    }

    /// Writes headings large and lists with room, as the card shows them, while the person writes.
    private func restyle() {
        guard let f = field, let c = fieldCard, f.markedTextRange == nil else { return }
        let s = f.textStorage, text = s.string as NSString
        s.beginEditing()
        text.enumerateSubstrings(in: NSRange(location: 0, length: text.length), options: [.byParagraphs, .substringNotRequired]) { _, _, whole, _ in
            let line = text.substring(with: whole)
            let (style, _) = c.type == .note ? styleOf(line) : (c.type == .link ? .heading : .text, line)
            let look = Looks.of(style, size: c.hasPicture ? "caption" : c.size)
            let p = NSMutableParagraphStyle()
            p.minimumLineHeight = look.height * self.cam.z
            p.headIndent = 0
            s.setAttributes([
                .font: Typeface.uiFont(look, scale: self.cam.z), .paragraphStyle: p, .kern: look.spacing * self.cam.z,
                .foregroundColor: style == .done ? Theme.muted : Theme.text,
            ], range: whole)
        }
        s.endEditing()
        if text.length == 0 { f.font = Typeface.uiFont(Looks.of(c.type == .link ? .heading : .text, size: c.hasPicture ? "caption" : ""), scale: cam.z) }
    }

    func textViewDidChange(_ f: UITextView) {
        restyle()
        placeField()
        // In a column, the cards under it make room.
        if var c = fieldCard, columnOf(cards, c) != nil {
            if c.hasPicture { c.caption = f.text } else { c.text = f.text }
            makeRoom([c])
        }
    }
    func textView(_ f: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
        guard text == "\n" else { return true }
        if fieldCard?.type == .task || fieldCard?.hasPicture == true { finish(); return false }
        guard fieldCard?.type == .note, range.length == 0 else { return true }
        let next = nextLine(f.text, range.location)
        if next.at == range.location + 1 { return true }
        f.text = next.text
        f.selectedRange = NSRange(location: next.at, length: 0)
        textViewDidChange(f)
        return false
    }
    func textViewDidEndEditing(_ f: UITextView) { if f === field { finish() } }

    /// Keeps what was written.
    func finish() {
        guard let text = field?.text else { return }
        finishField()
        letGo()
        desk.wrote(text)
        if let before { fly(before, 0.3) }
        before = nil
        ask()
        marked()
    }
    private func finishField() {
        let f = field
        (field, fieldCard) = (nil, nil)
        f?.resignFirstResponder()
        // It stays until the wall is drawn with the card.
        queue.async { DispatchQueue.main.asyncAfter(deadline: .now() + 0.06) { f?.removeFromSuperview() } }
    }

    @objc private func keys(_ n: Notification) {
        guard let end = (n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect), window != nil else { return }
        keyboard = max(0, bounds.height - convert(end, from: nil).minY)
        placeField()
    }

    /// A pencil pressed twice, or squeezed, is the rubber, and the pen again.
    func pencilInteractionDidTap(_ i: UIPencilInteraction) { rubber() }
    @available(iOS 17.5, *)
    func pencilInteraction(_ i: UIPencilInteraction, didReceiveSqueeze s: UIPencilInteraction.Squeeze) { if s.phase == .ended { rubber() } }
    private func rubber() {
        guard desk.pen else { return }
        desk.ink.rubs.toggle()
        Haptic.select()
    }

    // MARK: Dropped from another app

    func dropInteraction(_ i: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
        session.hasItemsConforming(toTypeIdentifiers: ["public.image", "public.url", "public.text", "public.data"])
    }
    func dropInteraction(_ i: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal { UIDropProposal(operation: .copy) }
    func dropInteraction(_ i: UIDropInteraction, performDrop session: UIDropSession) {
        let at = cam.wall(session.location(in: self)), providers = session.items.map(\.itemProvider)
        Task { [desk] in desk.put(await desk.session.cards(of: await Incoming.pieces(providers)), at: at) }
    }

    // MARK: Read aloud

    override var isAccessibilityElement: Bool { get { false } set {} }
    override var accessibilityElements: [Any]? {
        get {
            if let field { return [field] }
            let seen = window_
            return partsOf(cards).flatMap { ($0.zone.map { [$0] } ?? []) + $0.blocks.flatMap { $0 } }.filter { $0.box.meets(seen) }.map { c in
                let e = Spoken(accessibilityContainer: self)
                e.accessibilityLabel = Words.spoken(c, store)
                e.accessibilityFrameInContainerSpace = cam.screen(c.box)
                e.accessibilityTraits = desk.selected.contains(c.id) ? [.button, .selected] : .button
                e.act = { [weak self] in self?.desk.selected == [c.id] ? self?.desk.enter(c) : self?.desk.select([c.id]) }
                return e
            }
        }
        set {}
    }
    private final class Spoken: UIAccessibilityElement {
        var act: () -> Void = {}
        override func accessibilityActivate() -> Bool { act(); return true }
    }
}

/// The keys above the keyboard that write what a phone's keyboard hides: a box, a bullet, a heading.
private final class Keys: UIInputView {
    private weak var field: UITextView?
    private let done: () -> Void

    init(_ field: UITextView, done: @escaping () -> Void) {
        (self.field, self.done) = (field, done)
        super.init(frame: CGRect(x: 0, y: 0, width: 320, height: 48), inputViewStyle: .keyboard)
        let marks = UIStackView(arrangedSubviews: [
            key("checklist", String(localized: "To-do")) { [weak self] in self?.change { $0.begun("[ ] ") } },
            key("list.bullet", String(localized: "List")) { [weak self] in self?.change { $0.begun("- ") } },
            key("textformat.size", String(localized: "Heading")) { [weak self] in self?.change { $0.begun("# ") } },
            key("bold", String(localized: "Bold")) { [weak self] in self?.change { $0.marked(Mark.bold) } },
            key("italic", String(localized: "Italic")) { [weak self] in self?.change { $0.marked(Mark.italic) } },
            key("strikethrough", String(localized: "Strikethrough")) { [weak self] in self?.change { $0.marked(Mark.strike) } },
            key("link", String(localized: "Link")) { [weak self] in self?.link() },
        ])
        let scroll = UIScrollView()
        scroll.showsHorizontalScrollIndicator = false
        scroll.addSubview(marks)
        let end = key("checkmark", String(localized: "Done")) { [weak self] in self?.done() }
        for v in [marks, scroll, end] { v.translatesAutoresizingMaskIntoConstraints = false }
        addSubview(scroll)
        addSubview(end)
        NSLayoutConstraint.activate([
            end.trailingAnchor.constraint(equalTo: safeAreaLayoutGuide.trailingAnchor, constant: -8),
            end.topAnchor.constraint(equalTo: topAnchor), end.bottomAnchor.constraint(equalTo: bottomAnchor),
            scroll.leadingAnchor.constraint(equalTo: safeAreaLayoutGuide.leadingAnchor, constant: 8),
            scroll.trailingAnchor.constraint(equalTo: end.leadingAnchor),
            scroll.topAnchor.constraint(equalTo: topAnchor), scroll.bottomAnchor.constraint(equalTo: bottomAnchor),
            marks.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
            marks.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
            marks.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor),
            marks.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
            marks.heightAnchor.constraint(equalTo: scroll.frameLayoutGuide.heightAnchor),
        ])
    }
    required init?(coder: NSCoder) { fatalError() }

    private func key(_ symbol: String, _ name: String, _ act: @escaping () -> Void) -> UIButton {
        let b = UIButton(type: .system, primaryAction: UIAction(image: UIImage(systemName: symbol)) { _ in act() })
        b.accessibilityLabel = name
        b.tintColor = Theme.text
        b.widthAnchor.constraint(equalToConstant: 48).isActive = true
        return b
    }

    /// A link of the words selected, to the address that was copied if there is one.
    private func link() {
        guard UIPasteboard.general.hasURLs, let f = field, f.selectedRange.length > 0 else { return change { $0.linked() } }
        let url = UIPasteboard.general.url?.absoluteString ?? ""
        change { $0.linked(url.hasPrefix("http") ? url : "") }
    }

    /// Changes the words in the field so that the system's own undo takes it back.
    private func change(_ how: (Selected) -> Selected) {
        guard let f = field, let all = f.textRange(from: f.beginningOfDocument, to: f.endOfDocument) else { return }
        let next = how(Selected(f.text, f.selectedRange.location, NSMaxRange(f.selectedRange)))
        if next.text != f.text { f.replace(all, withText: next.text) }
        f.selectedRange = NSRange(location: next.from, length: next.to - next.from)
        f.delegate?.textViewDidChange?(f)
        Haptic.select()
    }
}
