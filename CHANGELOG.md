# Changelog

Released versions are tagged `vX.Y.Z` on GitHub. Changes on `main` after the last release go under *Unreleased*.

## Unreleased

### New
- **You feel the road.** Your car now rides on four springs, with the values of a normal small car. It dips when you brake, rocks back once when it stops, leans in a bend and lifts over a kerb. Rough streets, paving, tram rails and the joints of a bridge move the car, smooth asphalt hardly does. Cars near you dip and lean, too. The car itself drives and brakes exactly as before. If the movement makes you feel sick, turn off *The view moves with the car* in the settings under *View*.
- **Look left and right before you drive on.** Too little looking at junctions is the main reason to fail the real test. In practice, Glowlane now says calmly “Look left”, “Look right” or “Look both ways” when you drive into a junction where others go first and you did not look their way: priority from the right, give way, stop, roundabouts, a bending priority road and leaving a living street. At a green light or on a priority road nothing is asked. The keys for the shoulder check also look into the side street; mouse, touch, gamepad and camera work too. It is a hint, never a fault. The mock test stays silent, and the result page then gives you a tip.

### Improved
- **A large city loads faster and takes less memory.** The game now builds the roads and signs around you first and the rest while you drive, before you can see it. Before, it built every road of the city before the start. Offenbach gains the most.
- **The road is there when you change the place.** When you started an exercise or picked another street, the car stood without a road for a moment. The road at the car is now there from the first picture.

### Fixed
- **Cyclists do not stand still at a green light any more.** A cyclist who wanted to turn left and found no gap beside a queue stood at the edge of the road, even while the light was green, and passing them could cost you a mistake. Now they ride straight on.
- **Every parked car leaves room.** In a bend of a narrow one-way street in Offenbach a parked car stood askew and reached into the road, so you could hit it although you kept to your lane.
- **A red light in the middle of a lane change costs no mistake.** If you looked, moved over and then had to wait behind other cars, half in the new lane, the examiner asked for a second look when you drove on. Now the look before you moved over counts.
- **No kerb fault without a kerb.** In Berner Straße in Frankfurt (Kalbach) the examiner could say that you had driven over the high kerb, and end your mock test, although you kept to your lane. The end of a very short corner between two streets was measured on the wrong side. Now the examiner checks for a moment longer whether a wheel really is on the pavement.
- **One stop beyond the stop line is one mistake.** If you stopped with the front of the car over the line at a red light, the examiner wrote down the same mistake again every 20 seconds until the light was green.

## 2.2.1 (2026-12-24)

### In short
- **The street behind the menu runs smoothly.** It appears when the city is ready and needs about 40 % less work.
- **Reverse is easy to find.** In free roam, stop and press the brake again: the screen shows the key.
- **The examiner is fairer.** You may use a dashed cycle lane when you need the room, but never close to a cyclist. And a queue beyond a junction that you could not see coming is no longer your mistake. In a very sharp turn, the examiner no longer thinks that you drive the wrong way.
- **Steering wheels and gamepads:** the hints show the pedals and buttons of your device.
- **The settings fit low windows,** and you read what to do if the game cannot start.

### Kurz auf Deutsch
- **Die Straße hinter dem Menü läuft flüssig.** Sie erscheint, wenn die Stadt fertig ist, und braucht etwa 40 % weniger Rechenarbeit.
- **Den Rückwärtsgang findest du jetzt leicht.** Halte beim freien Fahren an und tritt noch einmal auf die Bremse: Der Bildschirm zeigt dir die Taste.
- **Der Prüfer ist fairer.** Auf den gestrichelten Radstreifen (Schutzstreifen) darfst du, wenn du den Platz brauchst, aber nie dicht bei einem Radfahrer. Und ein Stau hinter einer Kreuzung, den du nicht kommen sehen konntest, ist nicht mehr dein Fehler. In sehr engen Abbiegungen glaubt der Prüfer nicht mehr, dass du falsch herum fährst.
- **Lenkrad und Gamepad:** Die Hinweise zeigen die Pedale und Knöpfe deines Geräts.
- **Die Einstellungen passen in niedrige Fenster,** und du liest, was du tun kannst, wenn das Spiel nicht startet.

### Improved
- **The key for reverse is easy to find.** In free roam, stop the car and press the brake again. The screen then shows the key for reverse. In neutral, the screen shows the key with “Press once more”. With a gamepad or a steering wheel you see the button of your device.
- **The sources are clearer.** Under *Help › Sources* you now read which data comes from which source, each with its own licence.

### Fixed
- **A sharp left turn no longer ends your mock test.** In Waldschulstraße in Frankfurt (Rebstock) the examiner sent you left into a one-way street. While you were still turning, the game counted this as driving against the one-way street. The same error is repaired at 14 more sharp turns in Offenbach and Frankfurt.
- **No mistake for a queue you could not see coming.** When the cars beyond a junction stop only after you can no longer stop before it, waiting in the junction no longer counts as a mistake. Driving in although there is no room beyond it still does.
- **The street behind the menu runs smoothly.** Before, it could stutter, most of all right after loading and on a busy computer. After loading, the menu drew every car in the area in each picture, also those behind the camera, and finished the last parts of the city while the street was already in view. It now draws only what you can see, which takes about 40 % less work, and the street fades in when everything is ready, usually after less than a second. You can use the menu at once.
- **The right message when the game cannot start.** If the download worked but the game itself fails, the loading screen no longer sends you to check your connection. It says that the game could not start and what you can do next.
- **Steering wheel with manual gears: the screen shows your device.** Hints for the clutch and the gears now name the clutch pedal and the buttons of your wheel or gamepad, not the keys of the keyboard. The hint for the headlights does the same. If your wheel has no clutch pedal, you still see the key.
- **The settings fit low windows too.** In a very low window, half of the last tab was cut off, and so was the end of the list beside it. The title now stands next to the logo there, and every tab is in view. If a window is lower still, the tabs scroll.
- **Manual gears: the screen asks for the right gear.** If you must park backwards and you are in neutral, the screen now asks for reverse. Before, it asked for first gear.
- **Advisory cycle lanes have their own rule.** A cycle lane with a dashed line (Schutzstreifen) is part of the road: you may use it when you need the room, for example for an oncoming car. The examiner counted this as a mistake, as on a real cycle lane with a solid line. It now counts only if you stay on it without need or drive next to or close behind a cyclist there. The line on the road is dashed where the real one is, in every city.

## 2.2.0 (2026-12-23)

### In short
- **Your first drive is easy now.** The introduction teaches one thing at a time on a quiet street.
- **Look around with your head.** If your computer has a camera, Glowlane asks you at the start whether you want to use it. The view now stands still until you really turn your head, and the picture stays on your device. You can also drive with the keys.
- **The examiner is fairer.** A late signal is called “Indicated too late”, and a cyclist who waits beside you or a parked car that only signals no longer costs you a mistake.
- **Everything moves more calmly,** the street behind the menu and the other cars in bends.
- **On a phone you read at once** that you play Glowlane on a computer, and you can try four situations there.
- **English is now the default.** If your browser is set to German, Glowlane still starts in German.

### Kurz auf Deutsch
- **Die erste Fahrt ist jetzt leicht.** Die Einführung zeigt dir auf einer ruhigen Straße eins nach dem anderen.
- **Schau dich mit dem Kopf um.** Hat dein Computer eine Kamera, fragt Glowlane dich am Start, ob du sie nutzen möchtest. Der Blick bleibt jetzt ruhig, bis du den Kopf wirklich drehst, und das Bild bleibt auf deinem Gerät. Du kannst auch mit den Tasten fahren.
- **Der Prüfer ist fairer.** Ein später Blinker heißt jetzt „Zu spät geblinkt“. Wartet ein Radfahrer neben dir oder blinkt ein parkendes Auto nur, zählt das nicht mehr als dein Fehler.
- **Alles bewegt sich ruhiger,** die Straße hinter dem Menü und die anderen Autos in Kurven.
- **Am Handy liest du sofort,** dass du Glowlane am Computer spielst, und kannst dort vier Situationen ausprobieren.
- **Englisch ist jetzt die Standardsprache.** Ist dein Browser auf Deutsch gestellt, startet Glowlane weiter auf Deutsch.

### Improved
- **An easier introduction.** Your first drive teaches one thing at a time on a quiet street: speed, steering, braking, the indicator and the look over your shoulder, then one left turn with all of it. The next step comes only when you have managed the one before, and nothing counts as a mistake. Afterwards you choose between free roam and the mock test. The introduction is also ready sooner, because it takes place close to the test centre.
- **Look around with your head from the start.** If your computer has a camera, Glowlane now asks you once at the start whether you want to set it up. You then turn your head for mirrors and blind spots, as in the real test, and the picture stays on your device. You can also go on with the keys. As long as the camera is off, the home screen recommends it below your choices. Before, it was offered only once, after the introduction. With the camera on, the exercises no longer name keys for these looks.
- **The view stands still while you look ahead.** With head tracking, the picture moved a little all the time: when your head drifted, when you shifted on your chair and even when only your eyes moved. Now it stays where it is until you really turn your head, and then it turns as quickly and as far as before. If you sit a little differently after a while, it finds the new middle by itself.
- **Other cars turn smoothly.** Cars, buses and bicycles near you follow a bend in one even movement instead of small jerks.
- **Free roam: just the map.** You now see the map, your start and one button. The exercises stand under *Practise*.
- **Faster route planning.** Planning the next mock test takes less work. The routes are as varied as before.
- **Phones are told at once.** If you open Glowlane on a phone, you now read directly under the headline that it is not available on phones and that you play it on a laptop or computer. Two buttons follow: send yourself the link, or try four situations right there. The same words come after the four situations and when you open a link to a drive. Before, only a small line at the bottom said so.

### Fixed
- **Fair when a cyclist waits beside you.** If a cyclist stopped next to you at a red light and you both moved off, the examiner counted “Passed a cyclist too closely”. At junctions the 1.5 m do not apply then (§ 5 (4) StVO). It still counts if you steer towards the cyclist or stay close beside them. If a cyclist leaves the cycle lane next to you, you have three seconds to make room.
- **Fair at a parked car that signals.** If a parked car signalled and waited for you, the examiner could still count “Not ready to brake” while you passed it. This now counts only once the car has really set off and you do not brake in time.
- **A late signal is called late.** If you change lanes or pull out and the indicator has been on for less than a second, the card now says “Indicated too late”. Before, it said “no signal”, as if you had not indicated at all. The result page counts late and missing signals in separate lines.
- **No more swinging out before a sharp right turn.** At Dag-Hammarskjöld-Platz in Offenbach and at one street in each Frankfurt area, cars first pulled to the left before they turned right.
- **U-turns go to the left.** At 21 places in Offenbach and Frankfurt where you can turn round across a median, the examiner said “right” and wanted the right indicator. It is now left, from the left lane.
- **Another street from the pause is a clean start.** The car no longer jumps back to the old place, and the examiner no longer stays silent in the new street.
- **The moving street behind the menu runs evenly.** The camera used to follow the car in small jerks and jumped at bends and junctions. It now glides along with the car in one slow movement per shot, without swaying, and on slow computers the menu lowers its sharpness instead of stuttering.
- **Mirrors after a pause.** They no longer slow down the first pictures on slow computers, and they show the new street at once when you jump to another place.
- **Menus fit low windows.** On a small laptop or with the browser zoomed in, the bottom of the home screen was cut off, and the camera setup could push its buttons out of the window. The setup now shows the picture beside the text there. The home screen needs less height, and it scrolls when a window is still too low, just like the pause screen.
- **Your answer about statistics counts everywhere at once.** If you withdraw your consent, measuring stops at once, in other open tabs too, and the switch in the settings always shows your current answer. If you agree in the middle of a drive, that drive is not sent.

### Changed
- **English unless your browser is German.** A browser set to German still starts in German, every other one in English, now also one that names no language. A shared link shows its preview in English, a link to a drive too. The language you have chosen always counts.
- **We can see where it stutters.** If you agreed to statistics, a drive now also sends how often and how long the picture froze, the loading time and the picture quality.

## 2.1.1 (2026-12-23)

### Improved
- **Free roam or mock test: your choice.** The home screen now asks how you want to drive and shows free roam and the mock test side by side, same size and same weight, each with one line on what happens. Before, the only large button said *Choose where to start*, which belongs to free roam alone but looked like the first step for the mock test too. You now choose the start only after you picked free roam. Practice and the exercise for your last mistake stand below.
- Free roam is now called free roam in the pause and on the result as well, not *Practise*.

### Fixed
- **Trees with clear, bright leaves again.** The small twigs that came with 2.1.0 made street trees dark and blurred at driving distance. The leaves are back to their size and colour from 2.0.0. Trees far away still look the same as trees near you.
- **Street lamps shine again at night.** On most computers the lamp heads stayed dark in 2.1.0 although their light fell on the street.
- **Mirrors that move smoothly again.** Since the right mirror became visible all the time, each mirror was redrawn only 20 times a second on most screens. All three now get 30 or more pictures a second. On a computer that cannot keep up they are redrawn less often, but still more often than in 2.1.0.
- **A sharp picture that stays sharp.** If the computer is busy for a moment, the simulator lowers the picture detail and brings it back sooner than before. A short busy moment no longer makes the next drive start with a blurred picture. On slow computers, moving shadows are redrawn a little less often, so the picture stays sharp and just as fluid.
- **Even turns.** The car body, its lights and your view turn smoothly between driving steps, also when the picture rate changes.
- **Links to a drive work from a phone.** A phone that opened such a link downloaded the whole game only to say that you need a computer, and *Copy link* forgot the route. Now the start page with its four situations opens at once, and *Send the link to your computer* passes on exactly the drive you were sent.
- **Sources shown properly.** Help now shows the logo of Mapillary with a link, because the real traffic signs in Offenbach come from there.

## 2.1.0 (2026-12-22)

### Added
- **Free roam.** The practice list now starts with *Free roam*: pick a street on the city map, choose which way you want to go and drive wherever you like. You can zoom and move the map, street names and one-way streets are shown, and the text below says where you are heading. Nobody gives you directions, but mistakes are pointed out as in every practice drive.
- **A start page you can play.** Before anything is loaded, four situations from the simulator ask what you would do. A receipt adds up your mistakes: they cost nothing here. The page also shows the official failure rate with its sources, both city maps, and says what only a real car can teach you. The simulator itself is one click further, at `drive.html`; links you saved with a town or a route still open the drive directly. On a phone you can play the four situations and send yourself the link; the visit is counted anonymously, with nothing stored on the phone.
- **The typical situation at real junctions.** The practice list already named junctions in Offenbach and Frankfurt where people were injured in accidents. Now the situation those accidents have in common really happens while you arrive: a cyclist crosses the bicycle road, people step onto the street you turn into, a car comes towards you as you turn left, or the car in front brakes. It fits your own speed, and whoever looks and drives carefully gets through. The next visit is a little different, and now and then nobody comes, so you have to look every time. Afterwards one line tells you whether you let the other one go, and you can do it again. The list says what the official statistics record: how many accidents, with whom and at what time of day. If time and weather are on automatic, the drive takes place at that time.
- **Practise by topic.** The practice list starts with topics such as Autobahn joining and leaving, left turns across oncoming traffic, priority from the right, roundabouts, traffic lights with lanes, narrow places, country roads and the basic tasks. Each session takes you to three to five real places in Offenbach or Frankfurt, one after the other, and to other places next time. You start a little before each place, hear the examiner’s directions and read in one line how it went. At the end you see all places at a glance. A town only offers the topics it has enough places for.
- **Drive your mistakes again.** After a mock test, one button takes you back to the places where something went wrong, one after the other: about 100 metres before each, with the same way ahead. If you pass without the same mistake, the place is done.
- **A receipt for your drive.** The result of a mock test has a receipt with all your mistakes, to save or share. A link lets somebody else drive the same route. The picture is made on your device and is not sent anywhere.
- **Where you are.** The screen in the car names the street you are on, now in the mock test too and in larger letters. In Offenbach it adds the part of town.

### Improved
- **A mock test like the real one.** It now lasts up to 30 minutes and takes another way each time. In Offenbach every test has a town part, a 30 zone and a country road, and about four in ten also take the A 3 with joining, driving and leaving. Before, all tests used the same country road and most of them the same streets.
- **Cyclists look like people.** Cyclists near you are now real figures who hold the handlebar and turn the pedals, on a proper city bicycle with spokes, lights and mudguards.
- **Cars you follow look like cars.** Traffic has German number plates and rear lamps with a visible light pattern instead of plain red boxes. In the dark the glow sits on the lamps themselves, so you see at once when somebody brakes.
- **Livelier parks.** Lawns have lighter and darker patches instead of one flat green.
- **Trees with leaves of a natural size.** Street trees had leaves as large as a car door and a glaring green. They are now made of small twigs in several layers and calmer colours, and a tree looks the same from far away as from near.
- **One look for menus, directions and the start page.** Headlines, the examiner's directions and the speed now use the lettering of German road signs, so a direction is read at a glance. The street behind the menu is no longer so dark.
- **Test centres by their name.** Offenbach is now listed as *TÜV Offenbach*, like *TÜV Kalbach* and *TÜV Rebstock* in Frankfurt.
- **Directions at the right moment.** The examiner now announces a turn about eight seconds before the junction, however fast you drive: later in a 30 zone, earlier on a country road, and not at all while you still stand far back in a queue. Before, the call came at least 120 metres ahead, often twice as early as in a real test.
- **The examiner tells you the lane when time is short.** "Bitte ordnen Sie sich links ein" (please move into the left lane) now comes as its own call, early enough to look, indicate and move over calmly. If the next turn follows at once from another lane, you hear both together. Where there is time and the arrows on the road are clear, choosing the lane stays your task. A direction or a lane that was called too late no longer counts against you.
- **A home screen that starts where you are.** New drivers find the short introduction first. After that the first choice is free roam, followed by the mock test and the practice that suits your progress.
- **Real driving rules in the cities.** Offenbach and the Frankfurt areas now follow the mapped turn bans, stop and give-way signs, speed limits and roundabouts. Before, the examiner could send you round a corner where turning is forbidden, some stop signs were invented and a few limits were wrong. Frankfurt has many more of its real zebras.
- **A real mock test in the Frankfurt areas.** Kalbach and Rebstock had only part of a test. They now have a full route with tasks.
- **Traffic that keeps moving.** Cars no longer push into full streets and block whole streets for minutes. Nobody appears or vanishes in front of you, cyclists ride on when their lane ends, and people walk on along the pavement after they have crossed. At a few junctions two cars or a cyclist waited for each other for minutes; that is gone, and cars turning left finish their turn while the light is yellow.
- **Others look out for you.** If you and a turning car set off at the same moment, it now brakes for you in the junction. While you park or reverse round a corner, cars behind you leave room, and an oncoming car waits while the front of your car swings out. People who cross a road walk round a car that stands in their way, yours too.
- **Routes without hurried lane changes.** A mock test no longer sends you round a corner and straight across several lanes. The direction card and the hints also keep a turn to themselves until the examiner has said it.

### Fixed
- **A drive starts without freezing.** Starting, repeating or changing a drive stopped the picture for up to a second, and the first drive after an update did so several times. The game now prepares everything while it loads and keeps it for the next drive.
- **Frankfurt loads faster.** The shape of every street corner is now stored with the city, as in Offenbach, and no longer worked out again on each visit.
- **The indicator stays on until you have really turned.** Below about 25 km/h a short steer, for example to keep to the right before a right turn, switched it off without notice, and the examiner then said "no indicator" or "too late". It now goes off only after the car has turned.
- **Reversing at walking pace with the keyboard.** Holding the gas key in reverse went up to almost 20 km/h, which the examiner calls too fast. It now stays below 8 km/h.
- **Look out of the rear window while reversing.** In reverse, the key for the right shoulder check now turns you round to the rear window, and you stay turned until you press it again. Turning your head or the gamepad stick to the right does the same. Before, you only saw the passenger window. The key appears when you start to reverse without looking.
- **The right mirror is always in view.** It lies outside the window at every usual size. A small picture of it now stands in the bottom right corner until you look at the real one. With head tracking you still turn your head to it.
- **The key for reverse is there when you need it.** When a task asks you to reverse, the key stays on screen from the moment you stop until reverse gear is in, now in the mock test too. Before, the mock test showed no key at all, and in practice it disappeared again after a few seconds.
- **Fairer timing before a turn.** Indicating about 3 seconds before the turn is enough, also when two turns follow each other closely. A late signal now says that it was too late and when to indicate, and a signal that was off again before the turn is no longer called missing. The hint for the shoulder check comes when it counts, so following it no longer leads to a "too early" fault.
- **Right of way in roundabouts.** Cars that enter now wait for you when you drive in the ring. In a few roundabouts it was the other way round. Where a road forks, the examiner now says so instead of announcing a turn.
- **Other cars look before they move over.** A car whose lane ends on the Autobahn waits for a gap instead of driving into you, and a car that turns into a narrow street waits when it would swing into you.
- **Fairer to careful drivers.** Stopping up to three metres before a stop line counts as stopping, a person who is already past your car no longer ends the test, and staying in the middle of your lane is never a kerb fault. Holding up an emergency vehicle now is a small fault when there was room to pull over.
- **Streets at their right height.** Under and over bridges the car stays on its own road, also when a drive starts there or the car is put back.
- **Pauses that keep your place.** The drive pauses when you switch to another tab, a gamepad can pause it, and a result is no longer lost when you pause right after the end.
- A car with right of way that only just started from standing no longer gives you a fault when it has to brake for you, because you could not know that it would drive.
- *Restart exercise* in the pause now also works while you drive your mistakes again.
- The demonstration drive no longer creeps past slower cars on the right on the Autobahn.
- A basic task in free practice no longer ends with the examiner saying that the test is over.
- People on the pavement of a bridge ramp no longer sink into it up to their heads.
- The privacy page and the question about statistics now say exactly what stays in your browser after a "No": only the "No" itself, and no ID.
- **A true message when 3D graphics are gone.** After a graphics error, Chrome and similar browsers can block 3D for a page for about two minutes. The loading screen used to blame your connection and offered a button that could not help during that time. It now says what helps, watches for the end of the block and then offers to reload.

## 2.0.0 (2026-12-22)

### Added
- **Practise at real junctions.** The practice list now names a few junctions in Offenbach and Frankfurt where people were injured in accidents between 2021 and 2025. Each one tells you in one line what to watch for and starts far enough before the junction.
- **One calm hint at such junctions.** In practice, a short line tells you what to look for, once per junction. The mock test stays without hints, and an instruction, a warning or a red light always comes first.
- **Pictures of the real place while it loads.** The loading screen shows the place you chose, its name and honest progress, then fades into the live view. If something goes wrong, it says so and offers to load again.
- **All sources in one place.** *Sources* in the menu now opens a list with the credits for the map, the accident data, the timetable and the traffic counts.
- **Pavements with real life.** People now stroll, walk in pairs, chat, look into shop windows and wait at the bus shelters. How many there are follows the city's own data: a shopping street or a station is busy, a side street at night or in the rain is quiet.
- **Offenbach's real zebras and bus stops.** They now lie where they are in the real city, on both sides of the street. Invented ones are gone. The stop sign shows the real name and the bus lines.
- **Traffic like in the real city.** Main roads such as Berliner Straße are busy, side streets are quiet, and streets with an official traffic count follow it. More people cycle on the bicycle roads and at junctions with many bicycle accidents.
- **Delivery vans in the second row.** In city streets a van with hazard lights sometimes stands beside the parked cars. Slow down, let oncoming traffic through, check mirrors, indicate, look over your left shoulder and pass with room at the side. Other cars wait for each other too, and after a while somebody lets you through. The examiner now also judges how much room you leave.
- **People running for the bus.** While a bus waits with its hazard lights on, someone may hurry across the road to catch it. They only step out when a car at a fitting speed can still stop, and the bus keeps its door open for them.

### Improved
- **Real German house fronts.** The streets of Offenbach and Frankfurt now mix old town houses with stone frames and joints, post-war flats, brick houses, modern blocks, offices and halls. Neighbours wear different, muted colours. Windows have depth, frames, curtains and blinds, some are lit in the evening, and roofs are tiled in red, brown or anthracite. The streets need fewer draw calls than before.
- **A complete mock exam in 20 minutes.** Every exam in Offenbach now fits its time: town streets, a 30 zone, the emergency stop, a country road and a last task such as reversing or parking. Before, the time ran out about halfway along the route. The Autobahn is too far from the test centre for 20 minutes and is no longer part of this exam.
- **A shorter way when you are late.** If you drive slowly or miss a turn, the examiner leaves out optional parts first. If the time still runs out, you are asked to stop safely instead of being cut off, and the report names what was left out.
- **A second try at the emergency stop.** If you do not reach the speed for it, the examiner asks for it again later when there is time.
- **Calm menus with one next step.** The home screen offers one main button that follows your progress. Practice is one list with every exercise and a map. Cities, settings and help are plain lists that work with mouse, keyboard and screen reader.
- **A result you understand.** It names the verdict, the reason and the next exercise first. Every fault is one click away.
- **Drive first, camera later.** A first visit no longer has to pass a camera setup, a key drill and an introduction. The camera is offered after the first drive.
- **Keys that ask before they swap.** If a key is already in use, Settings tells you for what and lets you decide.
- **The street reads clearly at night and in rain.** With WebGPU, street lamps, headlights and wet roads now light cars, kerbs, walls, trees and signs just as they do with WebGL. Rain drops no longer glow, and lamps have a softer light that does not bleach pale walls.
- **Distant houses and towers have windows.** Houses in the mirrors and the towers on the horizon were blank boxes. They now show rows of windows and lit rooms in the evening.
- **Rounder street trees** instead of green columns, and calmer house colours in the simple towns.
- **A calmer view of the road.** One card at the top says where to go, one line at the bottom says what to do next, and the speed sits below it. The mini map, the fault counter, the look buttons and the second navigation box are gone; the map stays on the screen in the car when you practise.
- **One fault at a time.** The card says how serious the fault is, what happened and which key explains it. A minor fault no longer hides a serious one, and all faults are still in the result.
- **Hints that match the examiner.** Before a turn the practice hint goes mirror, indicator, shoulder check, and uses the same rule as the judgement.
- **You see where it happened.** The result and the pause name the street and the nearest crossing, so you can look at the real place.
- **Walkers that watch out.** They step around each other, bins, posts and parked cars, and they jump back towards the houses when a car comes onto the pavement.
- **Less work for the graphics card.** People further away are drawn together in one go, and vehicle lamps no longer send their whole memory in every picture. Older Intel laptops are now recognised with WebGPU too and start with the lighter picture.
- Speed warnings now appear in practice and exams as soon as you exceed the limit by more than 3 km/h. Sustained speeding above 5 km/h over in town or 10 km/h over outside town ends the test after three seconds. On unrestricted Autobahn stretches, the recommended 130 km/h is advice.
- Stop fully at the line. The examiner checks the light when your front bumper reaches it, allows you to wait for a blocked exit and checks mirrors and shoulders when you start turning. Signal after entering a roundabout even for the first exit.
- The examiner now checks whether you actually passed another vehicle, made room for an emergency vehicle or had space to accelerate. It also checks walking pace near buses with hazards, cyclist clearance, narrow sections and slow pavement crossings.
- The emergency stop command waits for a clear road and a speed close to 30 km/h.
- **An even picture on slow laptops.** The game now finds out whether the graphics card or the processor is too slow before it lowers anything. A slow graphics card gets a lower resolution. A slow processor keeps the sharp picture and draws mirrors, far parked cars and small street furniture less. If neither helps, the picture stays sharp and runs at an even 30 pictures per second instead of jumping between 30 and 60.
- **The second drive starts smooth.** The browser remembers for a week which picture quality suits this device, and tries a better one after a calm minute.

### Fixed
- **The bus is where the stop is.** In a city the bus now serves the next stop ahead of you. Before, most stops stayed empty for the whole drive.
- **The practice spot for zebras** starts with the crossing in front of the car.
- A few *Anlieger frei* signs stood at the very edge of a crossing road. They now stand clear of it.
- **Nobody pulls out in front of you any more because they overlooked you or another car.** Waiting drivers now see an approaching car all the way, also just after it left a junction and across short street sections. The demo drive looks just as far.
- **No collision with a car on the bridge above you.** At a few junctions that lie on a bridge, a car up there could count as a crash with the car on the road below.
- **Green means go at double junctions.** Two traffic lights a few metres apart now share one programme, as in the real city. Before, only one car per green got through some of them and you could stand in a queue for minutes.
- **No fault for somebody else's braking.** A car behind you that brakes for its own give-way line no longer counts as one you forced to brake.
- **Other cars brake when you turn into their way.** In a narrow street an oncoming car only reacted when you stood right in front of it. Now it brakes as soon as your turn leads into its way.
- **No odd instruction at the end of the test.** On some routes the examiner asked you to turn round shortly before the last task or after the test was over.
- **Fair amber.** If the light turns amber in the moment you set off on green, rolling on is no longer a fault. Driving into it when you could have stopped still is.
- **The demo drive no longer sets off on amber.** When it waited behind the line to turn left, it sometimes used the amber phase. Now it stays, as you must.
- **Slower through the bend.** Where the way straight on swings to the side at a junction, the demo drive and the other cars now slow down for it.
- **Fair signals on very short streets.** If the next turn comes right after a junction, the examiner no longer asks for a longer signal than the street allows.
- **Fair at narrow sections.** Moving off past an obstacle while the next oncoming car is still far away is no longer a fault. The examiner now allows for your car gaining speed.
- **Waiting while you park is right.** If you stop in the middle of parking to let cars pass, the task goes on. Other cars now also stop for the nose of your car when it stands across their lane, and the demo drive waits for traffic before it reverses.
- **Parking near the edge of the map.** During the last task the car is no longer put back again and again.
- **No dashed line in the sky.** One direction showed a thin vertical seam in the clouds.
- Lane lines now stop at a zebra crossing instead of running through its stripes.
- **Stripes on the front pillar** next to the windscreen are gone.
- The direction card no longer covers a traffic light when you stop at the line or look to the side.
- **The left mirror stood still on slower computers.** With two mirrors in view only one of them was refreshed. Now every visible mirror takes its turn.

## 1.10.0 (2026-12-22)

### Added
- **Streets that look like the real ones.** Aerial photographs of Hessen now decide where the ground beside the road is lawn and where it is paved, in Offenbach and all three Frankfurt areas. Frankfurt's street trees take their species, height and crown from the city's tree register.
- **The Frankfurt skyline.** Tall buildings have glass fronts and lit offices at night, and the towers stand on the horizon at their true place and height, also from Offenbach. A small flock of birds circles over the town by day.
- **Recorded driving sounds.** Tyres, wet road, wind, rain on the roof, a quiet town, birds, bus, S-Bahn, church bell and horn are now recordings. They get quieter while the examiner speaks. If they cannot load, the earlier synthetic sounds play.

### Improved
- **Steering and braking feel.** At low speed the wheel answers the keys sooner, changing from left to right is quicker, and the car rocks back gently after a firm stop. From 35 km/h the steering is as before.
- **Even motion on fast screens.** On 120 and 144 Hz screens the car moves the same distance in every picture instead of stepping.
- **Smoother on weak computers.** Fewer objects, simpler materials and fewer traffic lights are drawn far away, the sky is no longer missing at low quality, and the picture gets coarser only when that really makes the drive smoother.
- **Fewer hitches with WebGPU.** Building materials are prepared before the drive, and traffic lights and trees are no longer sent to the graphics card in every picture.
- **Clearer light.** Colours are a little stronger, signal lamps keep their true colour, and houses have more varied, calmer wall colours.

## 1.9.0 (2026-12-21)

### Added
- **Frankfurt am Main test areas**: drive real streets, LoD2 buildings, and municipal street trees across **TÜV Kalbach**, **TÜV Rebstock**, and **Frankfurt Innenstadt**, alongside the full **Offenbach am Main** exam city.
- **Single-scene 2-minute controls onboarding & skip option**: first-time drivers choose between a single continuous under-2-minute controls intro (gas, steering, blinkers, mirror/shoulder checks, and braking in one scene) or skipping straight to mock test preparation and the interactive Practice Map.
- **Direct keyboard steering & smoother tyre-path preview**: defaulted keyboard steering to direct control (`keyAssist: 'off'`, migrating legacy saved profiles), removed automatic junction turn hijacking and active-steer kerb-guard overrides so the driver always owns the wheel and lane choice, added post-steer cooldown for optional straight-road lane keeping, and unified tyre-path smoothing across key press and release.
- **Clean, non-overlapping instruction audio**: packed the 11 ElevenLabs UI clips into a single non-standalone bundle (`public/audio/ui.bin`), eliminated robotic OS TTS fallbacks over hidden lesson cards, added an async playback guard in `speak()`, and tightened menu music fade-out on drive start.
- **New German StVO examiner rules**:
  - Cyclist passing distance now enforces 1.5 m in town and 2.0 m outside town (StVO § 5 Abs. 4, #64), with no fault for waiting behind a cyclist.
  - Mirror and shoulder checks before crossing into a cycle lane or pulling out to overtake a cyclist on straight roads (#65).
  - Fault and practice hint for giving up priority at a clear priority junction without a reason (*Vorfahrt ohne Grund aufgegeben*, #60).
- **Source-Available License & Contributor Setup**: added [LICENSE](LICENSE) (All Rights Reserved — personal practice & PR contributions welcome, copying/redistribution prohibited), refreshed issue/PR templates, and updated [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [docs/CREDITS.md](docs/CREDITS.md).

### Improved
- **Faster, glitch-free camera head tracking (default)**:
  - Restored camera-first onboarding with one-click startup and automatic quick calibration, plus a keyboard fallback available at any time (including mid-drive and in Settings).
  - Fixed calibration-origin drift during held shoulder checks (`HT.auto`), cut detection-to-view latency, smoothed shoulder-check camera entry, cleared B-pillar obstruction on left shoulder checks, softened right-shoulder camera slide, and prevented mid-shoulder-check face-loss pauses.
- **Cockpit interior & steering wheel**:
  - Replaced the discontinuous modulo hand-snap animation with smooth continuous bounded wheel tracking, restyled driver hands as matte charcoal driving gloves, and added a Settings toggle to show/hide hands on the wheel (clean unobstructed wheel by default).
- **Smoother lane transitions & fairer kerb judgement**:
  - Added smooth geometric S-curve tapers (*Verziehungsstrecken*) and matching physical kerb curves at 272 width-changing pass nodes in Offenbach, fixed `carSlots` lane continuity, fixed stale lane-index carryover across edges, added pass-node narrowing lookahead to keyboard assist, stopped low-speed kerb boost from surging cruising cars over kerbs, added shallow-angle kerb deflection, debounced brief 5–10 cm micro-grazes, deduplicated continuous kerb scrapes, and made kerb hints directional.
- **More realistic German traffic & hazard pacing**:
  - Fixed the bug where pulling-out cars turned off their left indicator the instant they began moving; pulling-out cars now signal for 2.4 s before merging, yield if the learner is closing unsafely, keep blinking throughout the manoeuvre, and show brighter amber indicators with side-mirror repeaters.
  - Added early signalling on multi-lane turn approaches and Autobahn lane changes.
  - Balanced unlawful hazard events with a shared cooldown and realistic caps (at most 1 door-opening, 1 sudden brake, and 1 child/ball per exam instead of up to 8 doorings), added brake-light + ajar-door telegraphing before doors swing wide, and lowered aggressive right-of-way thieves from 12% to 2.5%.
- **Graphics realism & street style**:
  - Added CC0 Poly Haven weathered asphalt, sandstone, plaster, slate roof, cobble gutter, manhole, and 3D street-furniture assets (utility boxes, park benches, cafe seating) with WebGPU/WebGL optimizations.
  - Balanced city pedestrian styles and clothing palettes toward everyday city clothing styles and muted street palettes.

## 1.8.0 (2026-12-15)

- Keyboard steering follows tight turns more closely. Full keyboard assistance eases acceleration through corners when you hold the accelerator and steer together. Shift still requests full power.
- The two tyre paths damp small automatic corrections and respond directly to your steering. Press G to switch them on or off separately in practice and exams.
- The examiner gives earlier directions on multi-lane approaches. When a solid line or a short approach prevents a lane change, guidance looks for a legal exit from the current lane and replans from there.
- WebGPU renders the cockpit, sky, trees, shop windows and wet roads on supported browsers. WebGL remains available as a fallback.
- Offenbach gains updated building details, shop signs, road markings, animated pedestrians and vehicles. Developers can generate local city previews and compare storefronts against street photo candidates.

## 1.7.1 (2026-12-09)

### Fixed
- Traffic lights, signs and lamps no longer stand on the road.
- Footpaths and kerbs no longer lie on the road, junction surfaces no longer fold, and grass no longer flickers over
  yards.
- Bridges and ramps look right: piers beside the lanes below, guard rails, smooth ramps, no humps on the A 3, a median
  guard rail on the A 3 and A 661, and cars tilt on ramps.
- Turning cars no longer sweep over a learner who waits at the stop line.
- The A 3 past the Hanau exit has 3 lanes, as in reality.
- The keyboard turn help no longer takes a wrong turn when the straight path bends.

### Changed
- Developers: the test bot now drives the city.

## 1.7.0 (2026-12-09)

**Offenbach – whole city (Beta)** is now the only town in the menu and starts by default. It is still Beta.

### Added
- Real lanes from OpenStreetMap with turn arrows, and left-turn lanes into the median at paired lights.
- Real traffic signs (give way, stop, priority road, no entry, one-way) from Mapillary at their real places. 203
  junctions follow them.
- 30-zones with their signs.
- Bridges and overpasses in 3D on the A 3 and A 661.
- New exam routes to the west (left after the TÜV).
- Missing the A 3 exit now means a real detour: on to the next exit (Hanau) and back.
- At the edge of the map the examiner tells you to turn, then the drive continues on the route.
- The city loads faster and in parts, only when needed.
- You can drive without a webcam: mirror and shoulder checks work on keys.

### Changed
- House walls get darker towards the ground, and road and pavement have soft lighter and darker patches and a
  slight sheen, so surfaces look less new.
- Tree crowns are shaded as one round volume, with a sunny and a shady side, and lawns and verges show blades
  of grass.
- Tree crowns have smooth edges, sunlight shines through leaves against a low sun, and shadow edges are softer.
- Far streets, hills and tree lines fade into a light blue haze on clear and cloudy days. Rain, fog and night
  keep their visibility.
- At night every street lamp in town lights its street, as far as you can see, and no longer only the lamps
  near the car. Night frames are faster.
- Wet roads: water stands in the wheel tracks, the wet surface is glossy and gives sharp highlights, and rain
  makes rings in the puddles near the car.
- **Smoother cars.** Traffic cars have smooth body panels, round wheel arches with a fender lip, headlamp and
  tail-lamp units, rounder wheels and glossier paint that mirrors the sky.
- **Cockpit:** at dusk and at night the instruments give the cabin a faint light, so you see the wheel and your
  hands; the bonnet mirrors the sky; the fabric on the pillars is finer.
- **A clear day looks like a clear day.** The sky is blue with a few white clouds and a real sun, the sun is
  stronger and the sky light weaker, so houses, trees and cars throw clear shadows. Clear evenings get the same
  treatment. The sky is drawn once into a picture when the weather is set, so it costs no frame time.

### Fixed
- No fault for speeding up on an Autobahn on-ramp.
- Traffic no longer runs into a learner who stands just after a bridge.
- Fixes for exam faults #61 and #62, a stall at a dead end, and other fixes from our own testing.
- Graphics fixes (#57).
- Headlights no longer draw straight lines on the road at night and in rain; the light falls off softly to the
  sides and towards the car (#57).
- The town menu shows one town: the whole city of Offenbach (Beta). The game starts there by default, and a saved choice of another town moves to the city. The other towns still open with `?town=hanau`, `?town=offenbach` and `?seed=…`.

## 1.6.0 (2026-12-09)

### Added
- **Driving help** (Controls: Strong, Light, Off; Strong by default). On keys, Strong keeps the car in the middle of
  the lane it is in, through bends and on the ring of a roundabout, so a short or rough key press does not throw the
  car out of the lane. In a junction, steer into the turn and let go: the car finishes the turn. Above 25 km/h,
  jabbing the gas key gives a smoother speed. On the Autobahn it keeps the lane you are in, but merging and leaving
  stay with you. The help never picks a lane, a turn, a speed or an exit, never sets the indicator
  (it cancels after a turn as in a real car), and lets go when you steer out of the lane (for example around a cyclist) or hold a key toward the kerb,
  so the examiner judges everything you decide as before. Light is the help of 1.5.0; Off is no help.
- **Offenbach – whole city (Beta)** in the town menu. You drive in all of Offenbach: every street from
  OpenStreetMap, the real 3D buildings (LoD2), and the A 3 from exit 52 "Offenbach" to exit 53 "Obertshausen". An
  exam there is the full exam with the Autobahn. The Offenbach and Hanau you know stay the same.
  Still beta: the full exam is long (about 45 to 60 minutes, the goal is 25 to 30), some big junctions are not yet
  exact (dual carriageways are joined into one road, about 1 in 10 real junctions is missing), and the first
  load takes longer than in the other towns.

### Fixed
- **Mirror and shoulder checks are judged fairly.** Real checks no longer count as missed:
  - A look counts when it is just before the manoeuvre starts: the car starts to move off, starts to move over to
    the other lane, or starts to turn. Before, the game measured from the moment the car crossed the lane line or
    left the parking bay, and a look made just before moving off was "missing".
  - A shoulder check for a turn counts until the car has turned about 25 degrees. Before, it was "too late" 0.6 s
    after the steering wheel moved, while the car had hardly turned.
  - A look up to 4 s before the manoeuvre counts, and up to 7 s while the car moves at most 12 m (waiting at the
    line or creeping up to a junction). Before, 2.5 s for turns.
  - A mirror look counts up to 10 s before the manoeuvre starts, or a little before the indicator when you then
    wait for a gap. Before, 7 or 8 s before the car crossed the line.
  - A shoulder check before the indicator no longer counts as missing.
  - A cyclist or pedestrian nearby makes the fault serious only when there was no look at all or over the wrong
    shoulder, not when the look was a little early or late.
  - With the camera, a quick shoulder glance (head turned for 0.1 s) now counts.
  No look at all is still a fault, and so is a look long before or only after the turn.
- **Room for the tyres at tight junction corners.** At small junctions a left turn into a narrow street, the far kerb
  of a T-junction and the outer kerb of the bends at the corners of a generated town left the outer front tyre 0 to
  8 cm from the kerb, so a driver without the keyboard turn help scraped it. These corners now have a wider kerb
  radius or a slight bulge (at most 2 m along the street and 75 cm at the corner), and every traffic line keeps at
  least the room of the street itself, up to 20 cm. All other corners, the towns and the routes stay the same.
- **Leaving the test-centre yard in Offenbach and Hanau.** The whole paved yard now counts as road. Before, only the
  narrow yard lane did, so driving across the yard towards the gate, for example towards the right-hand curve of
  Rowentastraße and then left onto it, gave "drove over the edge of the road", "left the road", "touched the kerb" at
  the gate corner, or "used the oncoming lane". Driving off the yard, or onto a kerb or pavement outside it, is still a
  fault.

## 1.5.0 (2026-12-07)

### Added
- **Keyboard steering help** (Controls, on by default). A key is only on or off, so on keys the car now gets two
  small helps that a steering wheel does not need. When the car drifts toward the kerb by accident, the steering
  gently takes it back. Hold the key toward the kerb for more than half a second, drive at walking pace, or set the
  indicator to that side, and the help lets you go there. In a junction, a held steer key follows a clean curve
  through the turn; let go and the car straightens. Stick, mouse and wheel drive as before, and the examiner judges
  as before.

## 1.4.0 (2026-12-07)

### Changed
- **Kerbs like in a real town.** The kerb is high (13 cm) everywhere, and lowered at every driveway (each garage
  now has one), at both sides of zebra crossings and where people cross at junctions (flush on streets with a bike
  lane). The car meets the kerb with its tyres: creeping against a high kerb stops the car, gas takes it over, and
  the other gear or steering away always gets it off again, so it never hangs on the kerb edge. A paved pavement no
  longer drags the car like grass, which held the car on the pavement in the reverse exercise.
- Driving over a high kerb onto the pavement now fails the test, as in the real exam; a light touch stays a minor
  fault. Crossing the lowered kerb of a driveway is fine at walking pace and a minor fault above 10 km/h; driving
  onto the pavement at a crossing ramp is a serious fault. Touching the kerb during the reverse exercise is a flaw of
  the task. The corners used for reversing round a corner keep a normal high kerb, and parked cars keep driveways
  and ramps free.
- Kerbs at junction corners now count too: driving over a corner onto the pavement fails the test, as on a straight
  street. Turning into a driveway at walking pace is clean also while the car is still at a small angle. The corner
  kerbs of real towns now meet the street kerbs where a street bends just before the junction (no more wedges or
  steps), and the crossing ramps are drawn on the side of a parking bay too.
- **More traffic in town, like a normal weekday.** The moving cars now stay around you: they come in 160–450 m
  away, out of sight (never in the windscreen closer than 410 m), and leave when they are more than 540 m away
  beside or behind you, or 900 m ahead, instead of being spread over the whole map.
  How many there are depends on the roads near you: most on main roads, fewer in 30 zones, a few oncoming cars on the
  Landstraße. In town you now meet about one and a half to two times as many moving cars as before in the generated
  towns and about two and a half to three times as many in Offenbach and Hanau. The Autobahn keeps its own traffic.
- **Random traffic is normal or busy**, never light. Light traffic can still be chosen in the settings.
- **Easier car handling with the keyboard**, with the same car (turning circle, steering ratio, engine, grip). The
  steering is quicker at junctions (full lock in 1.15 s instead of 1.6 s) and comes back faster after a turn. A held
  steer key no longer corners hard enough to give the cornering-speed fault, also while braking (4.0 m/s² at every
  speed). With no steer key held, the car settles parallel to its lane, so a straight road needs a tap now and then
  instead of all the time; it never pulls the car to the lane centre. The brake key gives a firm normal brake first and
  eases off before the car stands, so a stop no longer ends with a jolt; Shift is still the full brake, and so is the
  plain brake key in the emergency stop. Stick, touch and mouse steer less wildly at full deflection: 5.5 m/s² up to 50
  km/h, then less with speed (4.0 m/s² at 90 km/h, 2.8 m/s² at 130 km/h).
- New name and look: **Glowlane – Fahrprüfung-Simulator (Klasse B)**. "Fahrsim" was too close to an existing
  driving-school simulator. New logo and icons, and a calmer palette: graphite and
  night-navy with an ice-blue accent instead of the yellow, which was almost the same colour as the minor-fault orange.
  Saved settings stay where they were.
- **The camera is now required.** Mirror and shoulder checks count only when you really turn your head, as in the
  test. The look keys (M, Z, X) are gone from normal play. A drive does not start until the camera is set up, and when
  the camera loses your face during a drive, the drive waits until it sees you again.
- **One language at a time.** The game picks German or English from your browser; you can switch on the first screen
  and in the settings. The "DE + EN" mode is gone.
- The main menu, the pause screen, the settings and the help share one full-screen look: a short list on the left,
  the game behind it. The menu has one action, **Start the test**; behind it a model drive plays by itself, so
  watching needs no button. Every screen fits without scrolling on a laptop.
- **Practice and Test drive are one mode now**, like the real test: no sat-nav, no map, no speed help. The look
  chips (mirror, left and right shoulder) stay and remind you, mistakes show at once, and the first drive has
  step-by-step tips.
- Fewer settings, in plain words, in five groups: Driving, Weather and traffic, Camera and seat, Controls, Sound and
  language. The route-number field is gone.
- **Choose your town from the menu:** a town line under the menu opens a picker with picture cards (Surprise me,
  Small town, Old town, Village, Suburb, and the real towns Offenbach and Hanau) and a "drive the same route again" switch. The town is built when the next
  drive starts, behind a short "Getting your drive ready" screen that names the town, so the start screen and the
  "press any key" do not come back.
- The language can be switched in the menu too (DE / EN, top right).
- Menus answer the keyboard: arrow keys to choose, Enter to start, Esc to go back.
- Cars brake before tight bends inside a street, and turn speeds at junctions follow the real curve of the path
  (some sharp turns are up to 2.4 km/h slower). Parked cars keep clear of tight bends and of the side roads at a
  junction (StVO §12).
- The demonstration driver commits to a junction with lights only after the stop line, and repeats the shoulder
  check while it waits to turn and while it rolls through a wide junction until it starts to steer.
- The examiner card shows a short form of each direction in big type ("Nächste Kreuzung rechts",
  "Kreisverkehr: 2. Ausfahrt"), with the second turn of a pair on a small line under it; the voice still says the
  full sentence. The test drive shows only the words, as a real examiner gives no arrow.
- Fault cards now appear at the top right under the counter, with an icon per fault type (mirror, shoulder check,
  indicator, speed, right of way, pedestrian and so on), a coloured stripe for how bad it is and a title of two to
  five words ("Schulterblick vergessen"). Up to three cards show at once, all the same size and stacked from the top,
  the newest first; serious mistakes stay longer, and the same mistake twice counts up (×2) instead of adding a card.
- The fault counter shows in the test too, kept simple: a face that shows how the drive is going (happy with no
  faults, calm with minor ones, worried when borderline, sad when failed), and the minor and serious faults with an
  icon and a word. A rising count pops once. No red panels or banners.
- The examiner card shows a big direction icon.
- The dashboard bar shows real warning-light icons (low beam, wipers, ABS, handbrake, indicators).
- Big keycap prompts show which key to press (handbrake, lights, indicator, look keys).
- All drive panels share one set of own-drawn icons, one glass style and one motion style; the display is only
  written when a value changes.
- Direction icons follow right-hand traffic: the roundabout runs anticlockwise, the U-turn goes to the left, and
  pulling out starts at the right kerb. The traffic-light and ABS icons are easier to read at small size.
- The pause, tip and crash screens cover the whole drive display again, and a key prompt hides while one is open.
- The webcam picture keeps clear of the sat-nav panel and the map, and it no longer shrinks in the top-left corner.
- The live count of good entries is the same number as in the end report.

### Added
- **New situation: a queue beyond a junction or the lights** (§ 11 Abs. 1 StVO). In about half of the test drives
  the traffic on one road after a junction stands still. Wait before the stop line or the junction until there is
  room for your whole car beyond it, even on green or with right of way. Stopping inside the junction is a serious
  fault, rolling over the stop line at the lights is a minor one, and holding up the cross traffic ends the test.
  Each has a tip in the report, and the report lists the situation as a driving task. Other cars, the demonstration
  driver and the test bot also wait before the junction now, and a car that has waited 25 s drives in anyway, so
  traffic never gets stuck. Waiting on a zebra crossing just after a junction counts as no room too. With help on,
  the examiner explains the rule while you wait before the junction. The queue drives off a few seconds after you
  stop up to 25 m before the junction (or further back behind a car that waits for room). There is no queue fault
  when the queue first came into sight too close to stop, or when it clears while you are already in the junction.
- A loading screen with a real picture of the town and real progress. One key or click continues and turns the
  sound on.
- First-visit setup in three short steps, in the same look as the loading screen: the note that this is a practice
  game (and the question about anonymous statistics), the camera (permission, face check, four practice looks in the
  car), and the controls (press each key once). Then the first drive starts with step-by-step tips.
- Menu sounds (focus, select, back, transitions, pass and fail) and a quiet menu ambience. They follow the Sound
  setting.
- The first-drive shader warm-up happens behind the loading screen, so the first seconds of a drive no longer stutter.
- Real towns from OpenStreetMap: Offenbach am Main (start at TÜV Hessen, Rowentastraße) and Hanau (start at the TÜV
  Service-Center). Pick them on the town screen in the menu or with `?town=offenbach` / `?town=hanau`. Streets keep
  their real curves, names, one-way rules, speed limits and traffic lights; residential streets are Tempo-30 zones
  with right before left, so every drive goes into and out of a 30 zone.
- In a real town each route number picks a different part of town, school street and stop sign, so two drives share
  about 40 % of their turns (issue #55). The same number still gives the same route.
- The car body leans out of bends, and braking moves weight to the front wheels so the car turns in more sharply.
- **Sign traps (issue #88):** the examiner sometimes names a turn into a road that a sign closes, as can happen in the
  real test. Traffic signs come before the examiner: go straight on or another allowed way, and after the junction
  the examiner confirms it and gives a new route. He says nothing about the sign before the driver has chosen a way.
  Driving in is a test-ending fault. The cases are sign 260 with "Anlieger frei" (the most common one), no entry
  (267), a one-way street the wrong way, a banned turn (209/214) and a road closed for works (250 with barriers).
  Nearly every test and practice route has a trap, about half of them a second one of another kind, and "Anlieger
  frei" comes first in about half of the town numbers; the same town number gives the same traps. Every town also has
  three or four "Anlieger frei" streets, often a works closure and a banned turn away from the route, which count
  after a detour and in free driving too; in free driving the examiner tries a trap at about 4 of 10 such junctions,
  at most once in 90 s. At a trap junction the indicator for the allowed turn is not judged as too late, because the
  driver decides there; turning without any indicator is still a fault. Stopping in the junction or braking hard
  there is a minor fault only when nothing gives a reason to wait (traffic with right of way, oncoming traffic for a
  left turn, pedestrians, a car ahead). The report has a tip and a checklist row for it.
- The real towns start at the real test centres. In Offenbach the car waits in a bay in the yard of the test centre
  and leaves through its gate onto Rowentastraße, which now exists in the game and meets Waldstraße at the traffic
  lights; the lights at Waldstraße / Eberhard-von-Rochow-Straße are back too. In Hanau the car waits on the yard's
  one-way loop and leaves through the exit gate onto the B 45, opposite Ostheimer Straße.
- Real buildings in the real towns: in the whole game area of Offenbach and Hanau the generated houses are replaced
  by the measured 3D building models of Hessen (LoD2, with their real flat, gable and hip roofs, about 4,600 and 5,200
  building parts), with window rows on houses and offices and cladding on halls. The ground between them follows
  OpenStreetMap: car parks, yards, service roads, parks, woods, trees, tree rows, fences and hedges. Draw calls and
  frame time stay at today's level.
- The test centres have their real shapes, a plain "PRÜFSTELLE" sign, flagpoles, a yard with parking bays, and in
  Hanau the hall, roller doors, fence and gates.
- Street name signs in the real towns show the real street names.
- Real-town streets look lived-in: the street side of each real building gets a door with a house number, shop
  fronts with awnings and generic signs where OpenStreetMap has a shop or café (and on commercial buildings along
  main streets), balconies on some houses, chimneys, brick and plaster facades, front gardens with hedges, fences and
  bins where there is room, and bus shelters at the real bus stops.

- The emergency vehicle with blue lights now sounds a two-tone siren (Martinshorn, issue #59). It is louder when the
  vehicle is near, comes from its side, stops when the vehicle is gone and follows the Sound setting.
### Fixed (real towns)
- A route could ask for a right turn that is sharper than a car can drive (Buchhügelallee into Spessartring in
  Offenbach); real-town routes now skip turns with a radius under 1.5 m.

### Fixed
- A car that had already chosen the side street before the "reversing round a corner" task started could still
  drive into it from the other end and stop behind the reversing car. It now takes another road.
- A car on a side road no longer takes your right of way while you wait, as you must, for pedestrians, a cyclist, a
  zebra or an oncoming car, nor in the first seconds after they passed. When a car does go first because you stood
  still, it stops again if you start after all.
- An emergency vehicle that cannot finish passing before the next junction drops back behind you instead of driving
  next to you; it no longer slides sideways or turns on the spot when it stands, and it pulls back in only with half
  the speedometer in metres in front of you. The car in front never brakes hard just after it pulled in in front of
  you, and an emergency vehicle that cuts in is not counted as "following too closely" for the first seconds.
- No new car comes down the side street that is kept empty for reversing round a corner or turning round.
- A car waiting at a traffic light to turn left across busy oncoming traffic now clears the junction early in the amber
  phase, once the oncoming cars stop, so you no longer wait behind it for several light cycles. It never does this
  while you come from the cross road.
- New cars no longer appear on a zebra, on a level crossing, next to pedestrians or next to the bus.
- Cars and cyclists left over from an old situation go away only when you cannot see them.
- A parked car no longer pulls out into a car that is just driving past it (the two cars could get stuck in each
  other and block the road).
- Pedestrians at a side-road crossing no longer lock a junction: cars stop before their crossing instead of on it,
  and when a standing car blocks the crossing, the pedestrians walk around it. Before, the learner could wait for
  them for the rest of the exam.
- A town picked in the menu, or a model-drive restart after the pick, no longer drives the new town's roads inside
  the old town's houses: the drive always reloads into the town that was built.
- After "Getting your drive ready", a setup step that is not done yet no longer opens on top of the running drive;
  the drive starts when the setup ends.
- The "We can't see you" screen no longer covers the report or stays into the next drive.
- Switching the language now also switches the key list in Controls and the camera note.
- The statistics question no longer pre-selects "Yes": both answers look the same, and it says what "No" means
  and that you can change it in the settings.
- The indicator turned off after a small steer: about 63° of wheel and back was enough, so a lane change or a
  correction could cancel it. Now it turns off only after the wheel turns at least 90° to the indicated side and comes
  back near the centre, as after a real turn.
- In a real town, a turn at a junction reached on a curved street counted as started at the junction mouth, so a
  correct shoulder check just before steering could be judged "too early".
- Real-town streets no longer have corners tighter than a car can drive (some were under 3 m radius) or houses
  standing on the road where a street bends back on itself. The parking task is always on a straight stretch.
- At a real-town light where two side streets get green together and their turns cross, the car coming from the
  right now has right of way, instead of both cars driving.
- When the car leaves the road (onto grass or a field) for about 3 s, or stands on the verge for 5 s with the gas
  pressed, it is put back on the nearest lane, standing and facing the right way, and the drive goes on. Before, the
  drive stopped on a crash screen, and a car that left the road inside a junction was never caught. In the test the
  "Left the road" fault stays. Each reset is sent to analytics (`car_reset`) with its reason.
- The "priority road turns" plate under a priority, give-way or stop sign shows its whole symbol again. The square
  drawing was cut to a flat strip, so the lines lost their ends and the frame, and on some streets a lamp-post poster
  hung in front of the plate. The plate is now taller, the lines are thicker, and the sign moves away from lamp posts.

### Removed
- The "Next level: webcam" card on the report (the camera is required now) and the speed assist left over from
  practice drives.
- Driving without a camera, the "How to drive" key panel in the menu and the head-tracking card.
- The Practice entry in the menu, the speed-limit assist and the speed limiter (B and 1–5), and the settings that
  only applied to practice (mistakes in practice, show the speed limit).

## 1.3.1 (2026-11-22)

### Removed
- The people talking outside shops and the voices at the school. They sounded unnatural, so the town is quieter
  instead: church bells, tram, bus and birds remain. The shop recordings are no longer shipped.

## 1.3.0 (2026-11-22)

### Changed
- People talking outside shops come from a real field recording (CC0), played as short random excerpts of five
  clips instead of the synthesized voices that sounded metallic on main roads.
- Town sounds are placed with head-related 3D panning, so front and back can be told apart on headphones. The
  whoosh of passing traffic and the level-crossing bell now come from the side they are on.

### Removed
- PostHog feature flags (`practice-lane-hints`, `fault-replay-beta`), the early access feature, cohorts and the
  drive-starts alert: with this few players they had nothing to compare. The lane hints in practice drives are
  always on, as before. `SIM.flags` is gone.
- Session replay during drives. The privacy notice no longer mentions screen recordings or feature switches.

## 1.2.0 (2026-11-19)

### Changed
- Lighting uses lux-based daylight presets and inverse-square street lights. Colours are converted to linear space
  once, weather fog stays consistent in mirrors and at the horizon, and mirrors preserve HDR highlights before
  applying the same tone mapping as the main view. Night and twilight adaptation applies consistently
  to the sun, sky and street lamps.

### Fixed
- The examiner gives earlier turn directions, including the way home while still on the Autobahn exit ramp.
  Close turns share one spoken instruction, with a reminder near a turn if the driver has yet to signal.

## 1.1.1 (2026-11-19)

### Fixed
- Cars on the priority road stopped before a junction for no reason when the learner edged past the give-way line
  to see, while still standing short of their lane. The learner took the gap and then got a priority fault. Cars
  now keep going unless the learner stands in their lane or drives into it. A car that stood still when the learner
  moved off no longer counts for a priority fault when it starts later. The analytics `fault` event has a new
  `sim_caused` property for priority faults right after the other car stood still.

## 1.1.0 (2026-11-19)

### Added
- Fahrsim brand: a logo (icon and word mark, SVG and PNG in `public/brand/`) and one colour theme in `css/theme.css`
  (brand yellow, accent blue, background, text, and good, warning and fault colours). The menu, HUD, report and
  privacy page use it, and a unit test checks that every text colour pair meets WCAG AA contrast. Red fault text on
  dark panels, the borderline stamp on the report and the pending onboarding steps were too faint and are now readable.

- Show webcam: the setting "Show webcam while driving" (off by default) now shows the camera picture in a small box
  with the face points and an arrow for the head direction, so a demo video shows the tracking at work. The button on
  the box moves it to another corner. The picture is only drawn on the screen; it is never saved or sent.
- Spatial town sounds from the cockpit. Hear conversations by shopfronts, children on school streets, birds in
  quiet areas, the bus pulling away, tram sounds at the crossing and church bells on the dashboard clock’s full hour.

### Changed
- Fahrsim supports computers only for now. On a phone the page shows "Please open Fahrsim on a computer" in German
  and English, with the logo and a "Copy link" button, and no drive can start. Tablets still play. The touch
  controls stay in the code and can be opened with `?phone`. Analytics send `unsupported_device_shown` and a
  `device_type` (desktop, mobile, tablet) with every event.
- The engine has a brighter small-car idle and revs. Road noise, wind and wet-road spray are quieter.
- Turning off Sound now silences the examiner along with the vehicle and effects.

### Fixed
- The fault "Zu langsames Fahren ohne triftigen Grund" almost never came: it needed 10 s in a row with no junction
  within 70 m, and never checked 30 km/h roads. Now it counts slow, unexcused driving (below 55 % of the limit) in a
  25 s window and gives the fault after 15 s, also at 30 km/h. A junction pauses the window instead of resetting it.
  A car or cyclist ahead, pedestrians or children, a narrow road, a bend, a railway crossing, a bus, an emergency
  vehicle, rain, fog, night, a basic task and the seconds after a stop still excuse slow driving. In practice the hint
  "Sie können schneller fahren" comes first. Each hint and fault is sent to analytics (`slow_driving`) with the
  excuses seen.

## 1.0.1 (2026-11-18)

### Changed
- One examiner voice: every sentence is now recorded with the same male voice (German Thorsten, English Alan). Before,
  most sentences without a recording were read by the device's own voice, so the examiner changed between a man and a
  woman. There is no system-voice fallback any more. The test-drive card now says that faults show briefly.

### Fixed
- Turning round or reversing round a corner could get stuck for good: while traffic on the main road was held for
  the reversing learner, a car leaving the side street waited for one of those held cars, so it never moved and the
  side street never became clear. Cars no longer wait for a car that is held at the line.

## 1.0.0 (2026-11-18)

The first release.

### Changed
- Driving feel: braking and steering share the same tyre grip (hard braking in a bend on a wet road now limits the
  turn), steering responds progressively with speed, the brake key builds pressure gradually and Shift + brake brakes
  at once, a light brake holds the automatic car still, and the view dips a little under braking. Engine sound follows
  rpm and load, tyres hiss on wet roads and scrub at the grip limit, ABS pulses, and the indicator clicks like a relay.
- Street-facing windows of shops and brick houses sit in real openings, and plaster houses have deeper surrounds and
  sills.
- Phones are played sideways on every screen: an upright phone shows "Please turn your phone sideways" on the menu,
  setup, consent question and report too, not only in the drive. Tablets keep the upright menu.
- Code: removed head-tracking code that could no longer run (the old calibration curve, the eye-glance mode and the
  setup's measuring mode) and unused state fields.
- Every drive has different conditions by default: time of day, weather and traffic are "Zufall · Random" (mostly
  day and clear, sometimes golden hour, dusk, night, overcast, rain or fog; light, normal or heavy traffic), and a new
  town each drive as before. A fixed choice in the settings still holds. Saved settings switch to Random once.
  Analytics reports the conditions of the drive.
- Phones and tablets can drive: an on-screen steering wheel (drag, it centres itself), gas and brake pedals to hold,
  and the indicator arrows, gear, handbrake, lights, wipers, mirror and shoulder checks in the HUD can be tapped (the
  look buttons stay visible in the test drive). Pause and "repeat" buttons, a compact landscape layout, and a request
  to turn the phone sideways when it is held upright. Hints name the buttons instead of keys. Analytics reports
  `input_device: touch`.
- The statistics question now comes first, as a centred dialog over the dimmed start screen (phones too), instead of a
  bar at the bottom that covered the menu and left an empty strip. "Yes" and "No" look the same.
- README: a "How a test drive goes" strip (choose the test, drive with the examiner, get the record sheet) built as
  product illustrations from a real capture of the game.
- Layout fixes on small screens: on phones the menu card fits the screen (the head-tracking button moves under its
  text), and the speed bar, look buttons and mini map fit without being cut off; below 1100 px the examiner's card no
  longer slides under the navigation box. The report now names practice drives ("Üben mit Hilfen") under Fahrart.
- CI runs the browser tests in four parallel shards (`--test-shard`, one test file each), so the slowest check finishes
  in a fraction of the time; every test still runs, and one "Browser tests" check passes only when all shards pass.
- three.js 0.187 (from r128) with the same look: colour spaces instead of encodings, light intensities in the new
  physical units (`render/light.js`), the custom shaders use the new texture-coordinate names, buffer update ranges
  use the new API. Colour management stays in the old mode for now, so colours are unchanged.
- Built with Vite: `npm start` runs the dev server (with reload), `npm run build` bundles the game into `dist/`,
  three.js comes from npm instead of a copied vendor file, the developer drive log loads only with `?live`, audio
  moved to `public/audio`. Tests and the bot run against the built game.
- Docs trimmed: the duplicate `assets/CREDITS.md` is gone (its table is in `docs/CREDITS.md`), the coding rules live
  only in `docs/CONVENTIONS.md` (CONTRIBUTING links to them), and an outdated note in the credits is fixed.
- Code audit: removed the head-tracking research notes (now built in), a dead function (`envSet`), two unread
  settings, unused styles and a global left over from the old script version; about 100 exports used only inside
  their own module are no longer exported; the Blender scripts' intermediate `models/*.glb` are no longer tracked.
- Code conventions written down in `docs/CONVENTIONS.md` (units, coordinates, shared state, names, faults, texts,
  tests). Prettier formats all code (`npm run format`, checked by `npm run lint`); ESLint also requires one variable
  per declaration.
- No comments in code: all comments were removed (JavaScript, Python, shell, workflow files, the page, generated
  data). ESLint (`house/no-comments`) and `test/unit/conventions.test.js` keep it that way; explanations live in
  `docs/ARCHITECTURE.md`, tests and commit messages. CONTRIBUTING.md rewritten as a full contribution guide.

### Added
- TypeScript type checking of all game code (`npm run typecheck`, also in CI) with no errors: mixed lists became
  named objects (key actions, gamepad buttons, scenery tables), the UI uses the `$`, `$$` and `$1` helpers.
- Hosted on GitHub Pages: https://abuzar-rasool.github.io/fahrpruefung-simulator/ (deployed from `main` by
  `.github/workflows/pages.yml`).
- Anonymous usage statistics with consent (`js/app/analytics.js`): PostHog EU, loaded
  only after the player agrees, switchable in the settings; drive, progress, fault, task and end events. Off until a
  project key is set.
- Usage statistics switched on: the PostHog EU project "Fahrprüfung Simulator" is connected (`ANALYTICS.key`), with
  client IPs discarded and autocapture, heatmaps, web vitals and console logs off in the project; still only after
  consent.
- More PostHog features, all only after consent: web analytics from the page views; JavaScript errors and unhandled
  promise rejections sent to error tracking (with an alert); a short optional survey after a finished exam or practice
  drive (`drive_finished`); feature flags copied into `SIM.flags`, which stays empty (defaults apply) without PostHog
  (`practice-lane-hints` gates the lane hints); an alert when drive starts drop. Session replay, heatmaps and
  autocapture stay off. Described in `privacy.html`.
- Performance statistics after consent: web vitals and one `perf_sample` per drive (median frame time and rate, GPU
  name if the browser gives it). All events carry `app_version`; errors are grouped by message. PostHog cohorts,
  annotations and an early access feature ("Fault replay", hidden) are set up.
- Full event set for activation, engagement, head tracking and quality: intro, mode
  choice, first move, first junctions, pause, repeated instructions, tips, report, settings, town style, head-tracking
  start/face found/set-up/lost, WebGL context lost, `consent_decided`; super properties `input_device` and
  `head_tracking_on`; person counters for exams. After "no", only a cookieless visit count is sent. UI modules only
  emit bus events; `js/app/analytics.js` does the tracking. Fixed: giving consent again after withdrawing it in the
  same visit captures again; events are no longer doubled when analytics is initialised twice.
- `drive_summary` once per drive with numbers on how people drive (speed against the limit, hard brakes, kerb
  touches, swerves, steering reversals, stops, stalls, crashes, mirror and shoulder checks per turn).
- Session replay after consent, only during drives: 20 % of drives, at least 30 s, 3D view at 2 fps, camera and
  head-tracking views blocked, inputs masked, kept 30 days.
- Privacy policy page (`privacy.html`, German with English summaries), linked from the menu and part of the public
  build: hosting, local storage, camera, and the consent-only usage statistics.
- The drive starts in the parking bay of a test centre (Prüfstelle) on a street at the edge of town, in a small
  business area, and the final parallel parking is near it. Each town number takes the exam items in one of the good
  orders instead of always the single shortest one (36 of 40 towns differ).
- Instruction card: disappears once the instruction has been followed (other messages after 12 s) instead of staying
  half-faded; the I key or a click on the card repeats the last instruction; in practice drives the sat-nav card
  pulses when the turn is less than 35 m away.
- Town styles: Kleinstadt, Altstadt (narrow half-timbered rows at the pavement, steep red roofs, shops also in side
  streets, more parked cars), Dorf (low houses, big gardens, more trees, fewer parked cars) and Vorstadt (white
  flat-roofed houses, hedges). Each town number has one; "Stadtbild" in the menu picks another. Roads and routes are
  the same in every style.
- Practice drives: when it is too late to change into the lane the route needs, the examiner says to stay in the lane
  and follow its arrow, and changes the route at once (no wrong-turn note).
- Lane guidance at traffic lights with a left-turn lane: the sat-nav card shows the lanes with the one the route
  needs lit, a practice hint and a spoken reminder (once, while there is still room to change lanes), and a tip for
  the wrong-lane fault.
- Real traffic signs: the official drawings of the German Verkehrszeichenkatalog (Wikimedia Commons, public domain),
  built into `js/data/signs.js` by `tools/build_signs.js`; sources in `docs/SIGNS.md`.
- A realistic sign forest: street-name plates at every corner in town, parking garage, children and wildlife signs,
  road-damage warnings, traffic-light warnings out of town, speed limits on both sides of wide roads.
- Speed limits with a condition plate that apply only while the condition holds: 70 "bei Nässe" on a country road,
  30 "22-6 h" on a stretch of the Hauptstraße (`limitNow` in `js/core/map.js`). The examiner, AI traffic and the test
  bot follow them; the fault text names the plate.
- Sign placement keeps every sign readable: a post that would hide another sign (front or back) from a driver moves
  further along the road.
- Right-of-way situations (`js/sim/situations.js`): several road users reach a junction together with the player –
  right before left from both sides, turning left with oncoming car and cyclist, leaving a side road with traffic
  from both sides, pedestrians crossing the street the player turns into. Up to 4 per exam, more in practice drives,
  where the examiner explains the order afterwards.
- Basic tasks at a junction (`js/sim/basictasks.js`): **turning round** (Umkehren), judged by the method – reversing
  right into a side street and driving out to the left is best; forwards in and reversing out, or turning on the road,
  are allowed with a note – and **reversing round a corner to the right**, judged on kerb distance, angle, how far in,
  corrections, looking round and walking pace. Other traffic waits while the car reverses at the junction.
- Each exam picks its basic tasks as in FeV Anlage 7: parallel parking or reversing round a corner (this one ends the
  drive), plus turning round and the emergency stop on the way. The demonstration driver and the test bot do them all.
- Disclaimer on the start screen and in the README: the simulator reflects the author's own understanding of the
  rules, without guarantee, and does not replace driving lessons or the official test.
- Examiner rule: pedestrians crossing the street you turn into have priority (§ 9 (3) StVO). AI traffic, the
  demonstration driver and the test bot give way to them too.

### Fixed
- Emergency stop: the reaction time now starts at the first touch of the brake, so the slower build-up of the brake key
  is not counted as a late reaction.
- Half-timbered houses no longer show flickering brown patches over their windows.
- Buildings no longer stand inside each other at street corners (seed 33105 had 32 such pairs), which made façades
  flicker and show the building behind. Placement now checks the real rectangles, not circles.
- After a crash, "Weiter üben" no longer leaves the old examiner message on screen: the examiner asks you to drive on
  and announces the next turn again when you get there.
- Camera blocked during head-tracking setup: the hint showed `<kbd>M</kbd>` as text instead of key symbols, and the
  consent banner covered the setup card. The keys now render as keys and the banner waits until the setup is closed.
- Demonstration drive: the view now turns to the rear-view mirror and the side mirrors, not only for shoulder checks,
  in a natural order (mirror, side mirror, then the shoulder) with realistic glance times, plus a mirror glance every
  8–10 s on longer stretches.
- Kerb: touching the kerb by a few centimetres (very common when moving over to turn right or when stopping) was a
  serious fault. Now a light touch is a minor fault ("Bordstein berührt"); only driving clearly over it stays serious.
  Practice drives warn "too close to the kerb" before it happens, and the tip explains how to turn right.
- Turning left from the straight-on lane while the left arrow was red (or going straight from the left-turn lane on
  red) was not judged as running a red light: the examiner now checks the light of the way actually taken.
- The demonstration driver now slows to walking pace in good time for a bus with hazard lights at its stop.

## Foundation (2026-11-17)

The first code in this repository (not a release).

### Added
- Exam, practice, free driving and demonstration modes in generated German towns with country roads and an Autobahn.
- Examiner with spoken directions and grading by the official task catalogue; report sheet like the test form.
- Head tracking with any webcam: mirrors, side view and shoulder checks with a clear on/off threshold.
- Live drive log (`?live`) for checking examiner decisions.
- Tests: 107 logic tests (with 3 full exams headless), 8 browser tests, the test bot for full routes, ESLint.
- Content Security Policy and checked settings storage.

### Changed
- The code is ES modules in layers (core, sim, input, render, audio, ui, app); the simulation runs without a browser.

### Fixed
- False faults found in real drives: pull-out indicator that cancelled itself, "wrong shoulder" text for a late
  check, keep-right next to parked cars, the narrow-section check, a double speeding fault, the shoulder check made
  while waiting at the line, the pull-out check for a car that had already left, and others (see the git history).
- Head tracking: no shoulder view from a small turn or a lost face, no stuck view, no jump to the other side.
- Demonstration drive: smooth turning, and the view shows its mirror and shoulder looks again.
- The Autobahn entry is signposted and announced; a missed instruction no longer leads into a loop.
