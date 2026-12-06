/* English words for the air mass quiz. Scores are in quiz.js: keep each question's options in the
 * same order as SCORES there, and keep the same number of options. */
window.QUIZ_TEXT = window.QUIZ_TEXT || {};
window.QUIZ_TEXT.en = {
  ui: {
    questionOf: "Question {n} of {total}",
    airMassSuffix: "{name} air mass",
    strengths: "Strengths", watch: "Watch out for", scores: "Your scores",
    atmosphere: "In the atmosphere", neighbour: "Closest neighbour",
    neighbourText: "Your scores also sit near {code}, the {name} air mass ({title}).",
    copy: "Copy my result", again: "Take it again",
    disclaimer: "Just for fun: a personality game built on a real classification, not a forecast or an assessment of you.",
    shareText: "I'm a {code} ({name} air mass): {title}. {tag}",
    copied: "Copied to your clipboard.",
    copyFailed: "Copy did not work here. Select the result and copy it by hand."
  },
  axes: [
    { k: "W", label: "Warmth", lo: "Cold", hi: "Hot" },
    { k: "H", label: "Moisture", lo: "Dry", hi: "Moist" },
    { k: "V", label: "Volatility", lo: "Stable", hi: "Volatile" }
  ],
  questions: [
    { t: "It's Saturday morning and nothing is planned. What does it look like?", o: [
      "Up at 5, silent house, one coffee, deep focus. Please don't text me.",
      "Slow and grey. A bookshop, a long walk, maybe light rain that suits my mood.",
      "A hard ride or hike in full sun. Little talking, big effort.",
      "A long brunch with friends that quietly turns into lunch."] },
    { t: "The group plans fall apart at the last minute. What do you do?", o: [
      "Say nothing. Cross it off and enjoy the silence. I rarely announce plans anyway.",
      "Feel a small wave of melancholy, then enjoy the quiet evening in.",
      "Go and do the thing alone. I wanted it, so I'm doing it.",
      "Improvise. Twenty minutes later I've found another crew and a better plan."] },
    { t: "Someone criticises your work in a meeting. Your reaction?", o: [
      "Say nothing. Go cold, fix it perfectly, send it back without a word.",
      "It stings all afternoon, then I work it out on a walk.",
      "Thank them warmly and ask how they feel about the whole project.",
      "React straight away, loudly and honestly. It's forgotten by the afternoon."] },
    { t: "Describe your desk, or wherever you work.", o: [
      "Bare. One notebook. Everything else is put away.",
      "Organised folders, labelled cables, a system.",
      "Everything arranged around the one project I'm obsessed with this week.",
      "Controlled chaos. I know where everything is, until I don't."] },
    { t: "Choose a holiday.", o: [
      "A remote cabin, no signal, snow outside.",
      "A desert road trip: empty highway, enormous sky.",
      "A beach resort with long dinners and sunsets. Everyone's invited.",
      "Island hopping with no itinerary, street food, one thunderstorm."] },
    { t: "How would a close friend describe your energy?", o: [
      "Clear and direct. A bit reserved until you know me.",
      "Thoughtful, a little moody, with depth under the surface.",
      "Bold and slow to start, but impossible to ignore once I'm going.",
      "Contagious. I'm the reason the room gets loud."] },
    { t: "Pick a soundtrack for your week.", o: [
      "Near silence and a single instrument.",
      "An instrumental focus playlist.",
      "Indie and lo-fi. A rainy-day mix.",
      "Warm soul and old favourites I can sing along to."] },
    { t: "Plans change suddenly. How do you feel?", o: [
      "Irritated for a minute, then I rebuild the schedule.",
      "Fine, but I'll do it my way.",
      "Shrug. I never told anyone my plans in the first place.",
      "Great. The chaos is the fun part."] },
    { t: "How do you handle stress?", o: [
      "Withdraw completely until it passes.",
      "Write the problem down, split it into parts, solve one at a time.",
      "Overthink it, then walk it off.",
      "Talk it out with someone, ideally over food."] }
  ],
  types: {
    cA: { code: "cA", name: "Continental Arctic", short: "Arctic", title: "The Hermit Frost",
      sceneAlt: "Animated illustration: a low sun over a vast Arctic ice sheet, with blowing snow and glinting ice.",
      tag: "Quiet, intense and extremely clear.",
      desc: "You run cold and dry, and you like it that way. You think best alone, say little, and mean all of it. People may find you hard to read, but you are the most stable presence in any room: nothing rattles you, and nothing gets past you.",
      strengths: ["Deep focus and zero drama", "Honest, minimal communication"],
      watch: ["Can freeze people out without noticing", "Takes a long time to warm up"],
      atmos: "Forms over Arctic ice sheets, Greenland and Antarctica. It is the coldest and driest air on Earth, and very stable: cold air sits near the ground under a strong inversion.",
      front: "Your opposite is mE. A meeting between you two draws a sharp front and a lot of weather." },
    cP: { code: "cP", name: "Continental Polar", short: "Polar", title: "The Clear-Headed Planner",
      sceneAlt: "Animated illustration: a frozen Siberian forest under a clear, cold sky, with smoke rising straight up from a cabin.",
      tag: "Cold, dry and very well organised.",
      desc: "You are calm, precise and a bit reserved. You like clean lists, clear information and plans that survive contact with reality. You can seem distant, but when something needs to move, you move fast and with a sharp edge.",
      strengths: ["Analytical and dependable", "Stays calm under pressure"],
      watch: ["Can seem cool to people who need warmth", "Dislikes improvised plans"],
      atmos: "Forms over cold land, such as Siberia and northern Canada. It is cold, dry and stable, with clear skies. When the Siberian High pushes it south, cold surges can reach Southeast Asia and help trigger heavy rain near the Maritime Continent.",
      front: "Your sharpest contrast is mT. Where you meet, cold air lifts warm moist air and storms follow." },
    mP: { code: "mP", name: "Maritime Polar", short: "Polar", title: "The Drizzle Philosopher",
      sceneAlt: "Animated illustration: a grey sky of low cloud and drizzle over a cool sea, with a lighthouse on a rocky headland.",
      tag: "Cool, reflective and a little cloudy.",
      desc: "You are thoughtful and feel things deeply. You do your best thinking on a grey day with a long walk. Your moods come in showers rather than storms: they arrive, they pass, and you feel better afterwards.",
      strengths: ["Empathy and depth", "Great at reflection and writing"],
      watch: ["Can linger on a bad moment", "Needs a little sunshine to recharge"],
      atmos: "Forms over cold oceans such as the North Pacific and North Atlantic. It is cool and moist. As it moves over warmer water it becomes unstable and produces showers and low cloud.",
      front: "Your opposite is cT. Between a damp thinker and a dry doer, the weather is mostly misunderstanding." },
    cT: { code: "cT", name: "Continental Tropical", short: "Tropical", title: "The Desert Sun",
      sceneAlt: "Animated illustration: desert dunes under a white-hot sun, with heat shimmer and a small dust devil.",
      tag: "Hot, independent and impossible to ignore.",
      desc: "You are bold and self-driven. You commit to a goal and go at it with intensity, usually without needing anyone's help. You warm up slowly, but once you are going, the whole room feels it.",
      strengths: ["Self-reliant and driven", "Handles heat, pressure and long hauls"],
      watch: ["Can be too intense or too blunt", "May skip the moisture: rest and company"],
      atmos: "Forms over hot deserts and dry interiors such as the Sahara and central Australia. It is hot and very dry, often capped by stable air above. Dry air from Australia's interior is part of what brings the dry season to southern Indonesia.",
      front: "Your opposite is mP. Dry heat meeting cool damp air makes a front, and often a dust storm or a very strange afternoon." },
    mT: { code: "mT", name: "Maritime Tropical", short: "Tropical", title: "The Warm Storyteller",
      sceneAlt: "Animated illustration: a warm tropical sea with drifting cumulus clouds, a sailboat and palm trees on a beach.",
      tag: "Warm, generous and full of company.",
      desc: "You are social and nurturing. You keep the table full, the stories flowing and the mood warm. You are mostly steady, but when something lifts you hard, you can build into a real storm.",
      strengths: ["Warmth and hospitality", "Makes everyone feel included"],
      watch: ["Can absorb too much of other people's mood", "Stays too long when you should leave"],
      atmos: "Forms over warm subtropical oceans. It is warm and humid. Over cooler surfaces it is stable and brings fog and low cloud. Lifted by a front or hills, it feeds thunderstorms.",
      front: "Your sharpest contrast is cP. When cold dry air pushes under you, storms break out." },
    mE: { code: "mE", name: "Maritime Equatorial", short: "Equatorial", title: "The Convective Heart",
      sceneAlt: "Animated illustration: a towering thunderstorm cloud with a rain shaft and lightning over a tropical island and sea.",
      tag: "Hot, humid and ready to boil over.",
      desc: "You are expressive, spontaneous and full of energy. Plans are a suggestion. Your mood builds all day, bursts into something loud and bright, and then clears. Most people find it easier to enjoy than to explain.",
      strengths: ["Contagious energy", "Fast to recover and forgive"],
      watch: ["Can overcommit on enthusiasm", "Needs an outlet before the pressure builds"],
      atmos: "Forms over the warm equatorial oceans. It is hot, extremely humid and unstable all the way up. This is the air behind the daily build-up of cumulonimbus clouds and afternoon thunderstorms over Indonesia.",
      front: "Your opposite is cA. You two rarely meet, and when you do, it is dramatic." }
  }
};
