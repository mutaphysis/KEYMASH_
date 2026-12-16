//! The forest's words for now, for a screen that shows the forest by itself (the Apple TV): the time of day and the
//! season outside, so the forest on the wall is the hour's. The host knows the local time; it hands over the hour,
//! month and day, and swaps the text in whenever these words change.

/// the words for `hour` (0–23) on `day` of `month` (1–12): no time word is an afternoon; seasons as the northern year
/// has them, by month; christmas from the 24th to the 26th of December (carols on the piano)
pub fn now_text(hour: u32, month: u32, day: u32) -> String {
    let time = match hour {
        21.. | 0..5 => "night",
        5..10 => "morning",
        10..14 => "noon",
        14..18 => "",
        _ => "dusk",
    };
    let season = ["winter", "spring", "summer", "autumn"][(month % 12 / 3) as usize % 4];
    let christmas = if month == 12 && (24..=26).contains(&day) { "christmas" } else { "" };
    [time, season, christmas].into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::now_text;

    #[test]
    fn words_for_now() {
        assert_eq!(now_text(15, 7, 1), "summer");
        assert_eq!(now_text(8, 4, 10), "morning spring");
        assert_eq!(now_text(12, 10, 3), "noon autumn");
        assert_eq!(now_text(19, 2, 28), "dusk winter");
        assert_eq!(now_text(2, 12, 1), "night winter");
        assert_eq!(now_text(21, 12, 24), "night winter christmas");
        assert_eq!(now_text(16, 12, 27), "winter");
        // the edges: 5 is morning, 10 noon, 14 afternoon, 18 dusk; March spring, December winter
        assert_eq!(now_text(4, 3, 1), "night spring");
        assert_eq!(now_text(5, 6, 1), "morning summer");
        assert_eq!(now_text(10, 9, 1), "noon autumn");
        assert_eq!(now_text(14, 11, 30), "autumn");
        assert_eq!(now_text(18, 1, 1), "dusk winter");
    }
}
