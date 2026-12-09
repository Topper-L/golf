const courses = {
  'Wood Ranch': {
    abbr: 'WRGC',
    title: 'Wood Ranch Golf Club, Scorecard rev 09/2025.',
    par: [4,5,3,4,4,5,3,4,4,4,4,4,3,4,5,4,3,5],
    tees: ['Gold','Blue','White','White tournament','Red','Silver','Blue/White','White/Red','Red/Silver'],
    index: { default: [3,13,15,7,1,9,17,11,5,2,8,4,10,14,16,6,12,18] },
    // Card nines, in card order. A round plays two of these. "1st 9" and "2nd 9" are the order played. A nine's name is shown beside that label when it has one.
    nines: [
      { id: 'n1', name: '', press: 'pressFront', holes: [0,1,2,3,4,5,6,7,8] },
      { id: 'n2', name: '', press: 'pressBack', holes: [9,10,11,12,13,14,15,16,17] }
    ],
    // Men's slope and rating stay with the course. The number entered for a player is already the course handicap on every tee, so it is not converted from an index.
    rating: {
      Gold: { slope: 140, rating: 74.4, par: 72 },
      Blue: { slope: 135, rating: 72.2, par: 72 },
      'White tournament': { slope: 133, rating: 71.6, par: 72 },
      White: { slope: 129, rating: 70.5, par: 72 },
      Red: { slope: 119, rating: 67.2, par: 72 },
      Silver: { slope: 105, rating: 61.0, par: 72 }
    }
  },
  'Sunset Hills': {
    abbr: 'SHCC',
    title: 'Sunset Hills Country Club.',
    par: [4,4,5,4,3,4,4,4,3,4,5,3,4,4,5,4,3,4],
    tees: ['Black','White','Red Short','Forward'],
    rating: {
      Black: { slope: 123, rating: 69.9, par: 71 },
      White: { slope: 120, rating: 68.6, par: 71 },
      'Red Short': { slope: 116, rating: 66.8, par: 71 }, // SCGA Men's Red; the chart has no separate men's Red Short
      Forward: { slope: 91, rating: 56.0, par: 71 }
    },
    nines: [
      { id: 'n1', name: '', press: 'pressFront', holes: [0,1,2,3,4,5,6,7,8] },
      { id: 'n2', name: '', press: 'pressBack', holes: [9,10,11,12,13,14,15,16,17] }
    ],
    index: {
      Black: [9,1,3,11,15,5,7,17,13,16,18,12,8,2,4,6,10,14],
      White: [9,1,3,11,15,5,7,17,13,16,18,12,8,2,4,6,10,14],
      'Red Short': [7,3,1,11,17,5,9,13,15,18,8,16,12,2,4,6,14,10],
      Forward: [7,3,1,11,17,5,9,13,15,18,8,16,12,2,4,6,14,10]
    }
  },
  // Valley and Oaks ranks: https://www.northranchcc.org/golf-tour
  // Lakes ranks: https://www.offcourse.co/courses/scorecard/north-ranch-country-club/
  // Valley/Oaks men's ratings: https://www.scga.org/images/uploads/pdfs/jobs/18753/north_ranch_-_valley-oaks.pdf
  // Each nine stores ranks 1–9. The nine played first takes odd strokes and the second takes even strokes.
  // Men's par from the same tour, rechecked Oct 2026. A 4 is the tour par, not a blank default.
  // Valley 4,4,3,4,4,4,3,5,4 (ranks 2,3,8,1,7,4,5,9,6). Oaks 4,4,5,3,4,5,4,3,4 (ranks 5,3,6,8,1,7,2,9,4).
  // Lakes 4,4,3,5,4,5,4,3,4. Valley 1 and Lakes 1 are par 5 for ladies; the card stores the men's par.
  // The tour prints handicap 11 on every Lakes hole, so Lakes ranks are the Offcourse men's 1–9: 1,6,9,3,2,7,8,4,5.
  // A four-nine course is test data only and is not listed here.
  'North Ranch': {
    abbr: 'NRCC',
    title: 'North Ranch Country Club, Westlake Village. Valley, Oaks, and Lakes. Men\'s pars. Ratings are the Valley/Oaks 18.',
    par: [4,4,3,4,4,4,3,5,4, 4,4,5,3,4,5,4,3,4, 4,4,3,5,4,5,4,3,4],
    tees: ['Black','Blue','White','Red'],
    indexMode: 'nineRank',
    index: { default: [2,3,8,1,7,4,5,9,6, 5,3,6,8,1,7,2,9,4, 1,6,9,3,2,7,8,4,5] },
    nines: [
      { id: 'n1', name: 'Valley', press: 'pressFront', holes: [0,1,2,3,4,5,6,7,8] },
      { id: 'n2', name: 'Oaks', press: 'pressBack', holes: [9,10,11,12,13,14,15,16,17] },
      { id: 'n3', name: 'Lakes', press: 'press_n3', holes: [18,19,20,21,22,23,24,25,26] }
    ],
    rating: {
      Black: { slope: 138, rating: 73.9, par: 71 },
      Blue: { slope: 135, rating: 73.1, par: 71 },
      White: { slope: 129, rating: 71.3, par: 71 },
      Red: { slope: 122, rating: 68.6, par: 71 }
    }
  }
};
