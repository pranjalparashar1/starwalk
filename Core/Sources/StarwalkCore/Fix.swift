import Foundation

/// One raw GPS reading, exactly as the iPhone gave it. Every one is kept, so that a better filter can
/// draw old walks again.
public struct Fix: Equatable, Sendable {
    public var time: Double // seconds since 1970
    public var lat: Double
    public var lon: Double
    public var accuracy: Double // meters, the radius it is within about two times out of three
    public var speed: Double // meters a second, or -1 when unknown
    public var course: Double // degrees from north, or -1 when unknown
    public var altitude: Double

    public init(time: Double, lat: Double, lon: Double, accuracy: Double, speed: Double = -1, course: Double = -1, altitude: Double = 0) {
        self.time = time
        self.lat = lat
        self.lon = lon
        self.accuracy = accuracy
        self.speed = speed
        self.course = course
        self.altitude = altitude
    }
}
