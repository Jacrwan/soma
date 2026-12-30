import Testing
@testable import SomaKit

struct HeardTests {
    @Test func growsAndCorrectsItself() {
        var h = Heard()
        h.take("Move", paused: false); h.take("Move my or go", paused: false); h.take("Move my orgo reading", paused: false)
        #expect(h.words == "Move my orgo reading")
    }
    @Test func keepsWhatCameBeforeAPause() {
        var h = Heard()
        h.take("Move my orgo reading to Friday.", paused: true)
        h.take("And", paused: false); h.take("And plan two hours", paused: false)
        #expect(h.words == "Move my orgo reading to Friday. And plan two hours")
        h.take("And plan two hours for calculus.", paused: true); h.take("", paused: true)
        #expect(h.words == "Move my orgo reading to Friday. And plan two hours for calculus.")
    }
    @Test func aPauseThatGoesOnIsNotSaidTwice() {
        var h = Heard()
        h.take("Plan my week", paused: true); h.take("Plan my week around the midterm", paused: false)
        #expect(h.words == "Plan my week around the midterm")
    }
    @Test func theSameFirstWordCanStartANewSentence() {
        var h = Heard()
        h.take("I have a lab report due on Tuesday", paused: true); h.take("I need", paused: false); h.take("I need three hours", paused: false)
        #expect(h.words == "I have a lab report due on Tuesday I need three hours")
    }
}
