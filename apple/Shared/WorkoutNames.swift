import HealthKit

func workoutIcon(_ t: HKWorkoutActivityType) -> String {
    switch t {
    case .running: "figure.run"
    case .cycling: "figure.outdoor.cycle"
    case .walking: "figure.walk"
    case .traditionalStrengthTraining, .functionalStrengthTraining: "dumbbell.fill"
    case .swimming: "figure.pool.swim"
    case .yoga: "figure.yoga"
    case .highIntensityIntervalTraining: "bolt.heart.fill"
    default: "figure.mixed.cardio"
    }
}

extension HKWorkoutActivityType {
    var name: String {
        switch self {
        case .running: "Run"
        case .cycling: "Ride"
        case .walking: "Walk"
        case .traditionalStrengthTraining, .functionalStrengthTraining: "Strength"
        case .swimming: "Swim"
        case .yoga: "Yoga"
        case .highIntensityIntervalTraining: "HIIT"
        case .hiking: "Hike"
        case .rowing: "Row"
        default: "Workout"
        }
    }
}
