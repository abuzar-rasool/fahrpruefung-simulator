# Changelog

Released versions are tagged `vX.Y.Z` on GitHub. Changes on `main` after the last release go under *Unreleased*.

## Unreleased

### New
- **Arrow keys or WASD.** One hand drives, the other hand looks around: arrow keys and `A` `D`, or WASD and the arrow keys. Your first press chooses. *Settings → Keys* shows both ways, and you can change or reset every key. Keys that you changed before stay.
- **Reverse with the brake.** Stop, press the brake again and hold it: the car drives back. Let go and it stops. Press the accelerator to drive forward. It does not start at a junction, at a crossing, in a queue or when somebody is close behind you. The key for reverse still works. You can turn this off in *Settings → Driving*.
- **Hazard lights.** Press `B`.

### Better
- **Drive sooner.** On computers with WebGPU, the first drive starts much earlier. The game prepares what you see from the car first, and the rest while you drive. Trees and people far away get their details a few seconds later. One bar shows the way from the page to the drive.
- **No mirror key.** You see all mirrors all the time, so there is no key for them any more. The examiner checks your looks into the mirrors only when you drive with the camera. Without it you get no mirror mistake. The shoulder check stays.
- **No cruise control.** Nothing holds the speed for you any more, neither the key `C` nor a click on the speed limit. You drive the speed yourself, as in the test.
- **A lamp at the corner.** At night, a lamp now stands where a street begins. You see side streets in time.

### Fixed
- **Streets that split in two.** Oncoming cars now have more room where a street splits into two one-way streets. Before, they could touch there.
- **Very short streets.** There is more room to stop between two junctions that lie close together.
- **Demo drive before a short street.** It waits before the junction when the car in front cannot drive on. Before, it could stop in the middle of the junction.
- **Signs no longer hide each other.** Close signs on the same kerb share one post by German rules, and each post looks for a clear spot along the real lane. Fewer traffic lights are hidden too.
- **Signs at night are easy to read.** Under a lamp or in your headlights, a sign was so bright that its picture faded. Now it is about as bright as by day.

### Kurz auf Deutsch
- **Pfeiltasten oder WASD.** Eine Hand fährt, die andere schaut: Pfeiltasten und `A` `D`, oder WASD und die Pfeiltasten. Dein erster Tastendruck entscheidet. Unter *Einstellungen → Tasten* kannst du wechseln, jede Taste ändern und alles zurücksetzen. Eigene Tasten bleiben.
- **Rückwärts mit der Bremse.** Halte an, drücke die Bremse neu und halte sie: Das Auto fährt rückwärts. Lässt du los, hält es an. Mit Gas geht es wieder vorwärts. An Kreuzungen, am Zebrastreifen, im Stau und wenn jemand dicht hinter dir ist, passiert das nicht. Die Taste für den Rückwärtsgang bleibt. Abschalten: *Einstellungen → Fahren*.
- **Warnblinker.** Drücke `B`.
- **Früher losfahren.** Auf Computern mit WebGPU beginnt die erste Fahrt viel früher. Das Spiel bereitet zuerst vor, was du aus dem Auto siehst, und den Rest während der Fahrt. Bäume und Menschen in der Ferne bekommen ihre Einzelheiten ein paar Sekunden später. Ein Balken zeigt den Weg von der Seite bis zur Fahrt.
- **Keine Spiegel-Taste mehr.** Du siehst alle Spiegel immer. Der Prüfer achtet nur mit Kamera auf deinen Blick in die Spiegel. Ohne Kamera gibt es dafür keinen Fehler mehr. Der Schulterblick bleibt.
- **Kein Tempomat mehr.** Nichts hält mehr das Tempo für dich, weder die Taste `C` noch ein Klick auf das Tempolimit. Du fährst dein Tempo selbst, wie in der Prüfung.
- **Eine Laterne an der Ecke.** Nachts steht jetzt dort eine Laterne, wo eine Straße beginnt. Du siehst Seitenstraßen rechtzeitig.
- **Straßen, die sich teilen.** Entgegenkommende Autos haben jetzt mehr Platz, wo sich eine Straße in zwei Einbahnstraßen teilt. Vorher konnten sie sich dort berühren.
- **Sehr kurze Straßen.** Zwischen zwei Kreuzungen, die nah beieinanderliegen, ist mehr Platz zum Halten.
- **Demofahrt vor einer kurzen Straße.** Sie wartet vor der Kreuzung, wenn das Auto davor nicht weiterfahren kann. Vorher konnte sie mitten auf der Kreuzung stehen bleiben.
- **Schilder verdecken sich nicht mehr.** Nahe Schilder am selben Straßenrand teilen sich nach deutschen Regeln einen Pfosten, und jeder Pfosten sucht einen freien Platz entlang der echten Spur. Auch Ampeln werden seltener verdeckt.
- **Schilder sind nachts gut lesbar.** Unter einer Laterne oder im Scheinwerferlicht war ein Schild so hell, dass sein Bild verblasste. Jetzt ist es etwa so hell wie am Tag.

## 2.8.0 (2026-12-26)

[FaazAbidi](https://github.com/FaazAbidi) made the two sides of the Autobahn, the wider view, the brighter pavement and fairer rules for signals and brakes. Thank you!

### Better
- **Side streets are easier to see.** The pavement is brighter than the road now, also in rain, and the kerb stands out. You see earlier where a street begins.
- **A wider view.** You see a little more of the car and the street. The seat is 10 cm further back and 1 cm higher. If you chose your own seat or field of view, it stays.
- **A word on a long road.** When no direction comes for 75 seconds in the mock test, the examiner says: "We carry on from here." After two and a half more minutes without a direction you hear it again.
- **No map in practice.** The screen in the car now shows the time and the radio, as in the mock test. Listen and find the street yourself.
- **Free roam map without a blue line.** The line looked like a route, but it was only the street you were on.
- **Statistics.** If you agreed, a drive also sends how long your computer needs for a picture and how often the picture quality changed. This shows us what is slow.

### Fixed
- **The Autobahn has two separate sides in Paderborn and Bamberg.** The central barrier no longer stands in the left lane, and no oncoming car comes into it. Exit lanes begin on the right, where they really are. Offenbach and Frankfurt follow with their next map.
- **Brake at the junction before.** You no longer get a right-of-way mistake at one junction because a car braked for you at the junction before.
- **Stopping in time.** You no longer get a serious mistake when you stop just before the way of somebody who goes first, for example after a curve or in the middle of a left turn. Driving in front of them still counts.
- **Houses come after a bad connection.** When a download failed once, some streets stayed without houses, lamps and trees. Now the game asks again.
- **Road at the end of the map.** When the game puts you back on a street far away, the road is there as soon as its map is loaded.
- **Signal right after a direction.** You no longer get a mistake when you signal at once and first drive straight through a junction where you cannot turn that way.
- **Clear direction behind two junctions.** The examiner no longer says "at the next junction" when you cannot turn that way there. They now say "the next available turn".
- **Cars after a traffic jam.** When the jam is over, these cars overtake a cyclist again. They no longer crawl behind for minutes, with you behind them.
- **Cars behind a short street.** In the practice town, other cars see you in time behind a very short street. They no longer brake hard there, and you no longer get a give-way mistake for it.
- **Joining the Autobahn.** While you are still slow after joining, fast cars stay in the left lane. They no longer move in behind you and brake hard. The demo drive finds a gap when it had to stop at the end of the acceleration lane.
- **Signal for a lane or fork behind a junction.** Oncoming cars no longer brake hard because they think that you turn at this junction. You get no mistake for this signal when the examiner asked for it.
- **People at tram stops.** Waiting passengers no longer appear out of nowhere at the edge of your view.
- **Start page on a phone.** A quick tap on an answer always counts. Before, the page was still moving, and the tap could miss or hit the other answer.

### Known faults
- **Autobahn in Offenbach and Frankfurt.** In some places a crash barrier still stands in the left lane.
- **Streets that split, and very short streets.** Two cars can touch there. The repair is in work.
- **Autobahn exit in the demo drive.** The car jumps about 10 metres ahead there. When you drive yourself, this does not happen.

### Kurz auf Deutsch
- **Seitenstraßen sind besser zu sehen.** Der Gehweg ist jetzt heller als die Straße, auch bei Regen, und der Bordstein hebt sich ab. Du siehst früher, wo eine Straße beginnt.
- **Mehr Überblick.** Du siehst etwas mehr vom Auto und von der Straße. Der Sitz ist 10 cm weiter hinten und 1 cm höher. Hast du Sitz oder Blickfeld selbst eingestellt, bleibt es so.
- **Ein Satz auf langer Straße.** Kommt in der Probeprüfung 75 Sekunden lang keine Ansage, sagt der Prüfer: „Wir fahren hier weiter.“ Nach zweieinhalb weiteren Minuten ohne Ansage hörst du es noch einmal.
- **Keine Karte beim Üben.** Der Bildschirm im Auto zeigt jetzt Uhrzeit und Radio, wie in der Probeprüfung. Hör zu und finde die Straße selbst.
- **Karte beim freien Fahren ohne blaue Linie.** Sie sah wie eine Route aus, war aber nur die Straße, auf der du gerade fährst.
- **Statistik.** Hast du zugestimmt, sendet eine Fahrt auch, wie lange dein Computer für ein Bild braucht und wie oft die Bildqualität wechselte. So sehen wir, was langsam ist.
- **Die Autobahn hat in Paderborn und Bamberg zwei getrennte Seiten.** Die Mittelleitplanke steht nicht mehr im linken Streifen, und kein Gegenverkehr kommt hinein. Ausfahrstreifen beginnen rechts, wo sie wirklich sind. Offenbach und Frankfurt folgen mit ihrer nächsten Karte.
- **Bremsen an der Kreuzung davor.** Du bekommst an einer Kreuzung keinen Vorfahrtsfehler mehr, weil ein Auto an der Kreuzung davor für dich bremsen musste.
- **Rechtzeitig anhalten.** Es ist kein schwerer Fehler mehr, wenn du kurz vor dem Weg von jemandem anhältst, der Vorfahrt hat, zum Beispiel nach einer Kurve oder beim Linksabbiegen. Vor ihm zu fahren, zählt weiterhin.
- **Häuser kommen auch bei schlechter Verbindung.** Schlug ein Download einmal fehl, blieben manche Straßen ohne Häuser, Laternen und Bäume. Jetzt fragt das Spiel noch einmal.
- **Straße am Ende der Karte.** Setzt dich das Spiel auf eine weit entfernte Straße zurück, ist die Fahrbahn da, sobald ihre Karte geladen ist.
- **Blinken gleich nach der Ansage.** Das ist kein Fehler mehr, wenn du vorher geradeaus über eine Kreuzung fährst, an der du nicht in diese Richtung abbiegen kannst.
- **Klare Ansage hinter zwei Kreuzungen.** Der Prüfer sagt nicht mehr „an der nächsten Kreuzung“, wenn du dort nicht in diese Richtung abbiegen kannst. Jetzt heißt es „bei der nächsten Möglichkeit“.
- **Autos nach einem Stau.** Ist der Stau vorbei, überholen diese Autos wieder Radfahrer. Sie schleichen nicht mehr minutenlang hinterher, mit dir dahinter.
- **Autos hinter einer kurzen Straße.** In der Übungsstadt sehen dich andere Autos hinter einer sehr kurzen Straße rechtzeitig. Sie bremsen dort nicht mehr stark, und du bekommst dafür keinen Vorfahrtsfehler mehr.
- **Auffahren auf die Autobahn.** Bist du nach dem Einfädeln noch langsam, bleiben schnelle Autos links. Sie wechseln nicht mehr hinter dich und bremsen dann stark. Die Demofahrt findet eine Lücke, wenn sie am Ende des Beschleunigungsstreifens halten musste.
- **Blinken für Fahrstreifen oder Gabelung hinter einer Kreuzung.** Der Gegenverkehr bremst nicht mehr stark, weil er denkt, dass du an dieser Kreuzung abbiegst. Hat der Prüfer es angesagt, ist dieses Blinken kein Fehler.
- **Leute an der Straßenbahnhaltestelle.** Wartende Fahrgäste tauchen nicht mehr plötzlich am Rand deines Blickfelds auf.
- **Startseite auf dem Handy.** Ein schneller Tipp auf eine Antwort zählt immer. Vorher bewegte sich die Seite noch, und der Tipp ging daneben oder traf die andere Antwort.
- **Bekannte Fehler.** Auf der Autobahn in Offenbach und Frankfurt steht an manchen Stellen noch eine Leitplanke im linken Fahrstreifen. Wo sich eine Straße teilt und in sehr kurzen Straßen können sich zwei Autos berühren. In der Demofahrt springt das Auto an der Autobahnausfahrt etwa 10 Meter nach vorn. Fährst du selbst, passiert das nicht.

## 2.7.0 (2026-12-26)

[FaazAbidi](https://github.com/FaazAbidi) made the signs on the right, full screen, the calm start on the Autobahn, the trees at bridges and more. Thank you!

### New
- **Full screen.** A drive starts in full screen. Esc only pauses; hold Esc to leave full screen. The game remembers your choice. A button on the home and pause screens switches it.

### Better
- **Directions come earlier.** The examiner speaks about 10 seconds before a turn. You have time for mirror, signal and brakes, also on short streets.
- **Longer look when you are slow.** If you slow down to walking pace while you still look over your shoulder, the view goes back to that side and stays there.
- **No camera question any more.** You look around with the keys. A small line in the menu opens the camera set-up. If you use the camera, it stays on.
- **Less graphics memory.** The game loads only the street names around you, not those of the whole city. The signs look the same.

### Fixed
- **Calm start on the Autobahn.** The exercise waits until you press the gas, with free road ahead. On a ramp you start from standing.
- **Whole road on long straights.** On long straight streets, most of all on the Autobahn, a part of the road or its edge could be missing until you came nearer. Now it is always there.
- **Signs on the right.** Traffic signs now stand on the right side of the street, as in real life. Fewer signs hide behind each other or in front of a traffic light.
- **Cars with priority drive on.** They no longer brake when you can still stop, or when you wait beside their way. They still brake when you drive in front of them.
- **Waiting before parked cars.** You no longer get a mistake when you wait close behind them for the oncoming traffic.
- **Car that turns into your street.** It no longer stops dead beside you when you drive out. Where two cars do not fit, it waits for you.
- **Car in front of you.** It no longer brakes hard after a turn because you follow it.
- **Trees on bridges.** No tree grows through a bridge or ramp any more. You see the road, the signs and the traffic lights there.
- **Another mock test each time.** In Frankfurt and Offenbach you no longer get the same route twice in a row, also after a new visit or from free roam.
- **Street names at night.** On the map of Frankfurt and Offenbach, street names no longer shine bright white in the dark.

### Known faults
The next version repairs these.
- **Autobahn.** In some places a crash barrier stands in the left lane.
- **Very short streets.** Two cars can touch there, and the examiner sometimes gives a wrong mistake.

### Kurz auf Deutsch
- **Vollbild.** Eine Fahrt startet im Vollbild. Esc macht nur eine Pause; halte Esc gedrückt, um das Vollbild zu verlassen. Das Spiel merkt sich deine Wahl. Ein Knopf auf dem Startbildschirm und in der Pause schaltet es um.
- **Ansagen kommen früher.** Der Prüfer spricht etwa 10 Sekunden vor dem Abbiegen. So bleibt Zeit für Spiegel, Blinker und Bremse, auch in kurzen Straßen.
- **Längerer Blick bei langsamer Fahrt.** Bremst du auf Schritttempo ab und schaust noch über die Schulter, geht der Blick wieder zu dieser Seite und bleibt dort.
- **Ruhiger Start auf der Autobahn.** Die Übung wartet, bis du Gas gibst, und der Weg vor dir ist frei. Auf einer Auffahrt startest du im Stand.
- **Keine Frage nach der Kamera mehr.** Du schaust dich mit den Tasten um. Eine kleine Zeile im Menü öffnet die Einrichtung der Kamera. Nutzt du die Kamera, bleibt sie an.
- **Ganze Straße auf langen Geraden.** Auf langen geraden Straßen, vor allem auf der Autobahn, konnte ein Stück der Fahrbahn oder ihres Randes fehlen, bis du näher kamst. Jetzt ist sie immer ganz da.
- **Schilder stehen rechts.** Verkehrsschilder stehen jetzt wie in echt am rechten Straßenrand. Weniger Schilder verdecken einander oder eine Ampel.
- **Autos mit Vorfahrt fahren weiter.** Sie bremsen nicht mehr, wenn du noch anhalten kannst oder neben ihrem Weg wartest. Fährst du ihnen vor das Auto, bremsen sie weiterhin.
- **Warten vor parkenden Autos.** Es ist kein Fehler mehr, wenn du dicht dahinter auf den Gegenverkehr wartest.
- **Auto biegt in deine Straße ein.** Es bleibt nicht mehr plötzlich neben dir stehen, wenn du herausfährst. Passen zwei Autos nicht nebeneinander, wartet es.
- **Auto vor dir.** Es bremst nach dem Abbiegen nicht mehr plötzlich, weil du ihm folgst.
- **Bäume an Brücken.** Kein Baum wächst mehr durch eine Brücke oder Rampe. Du siehst dort die Straße, die Schilder und die Ampeln.
- **Jedes Mal eine andere Probeprüfung.** In Frankfurt und Offenbach kommt nie zweimal hintereinander dieselbe Strecke, auch nicht nach einem neuen Besuch oder aus der freien Fahrt.
- **Weniger Grafikspeicher.** Das Spiel lädt nur die Straßennamen in deiner Nähe, nicht die der ganzen Stadt. Die Schilder sehen gleich aus.
- **Straßennamen bei Nacht.** Auf der Karte von Frankfurt und Offenbach leuchten Straßennamen im Dunkeln nicht mehr grellweiß.
- **Bekannte Fehler.** Auf der Autobahn steht an manchen Stellen eine Leitplanke im linken Fahrstreifen. In sehr kurzen Straßen berühren sich manchmal zwei Autos, oder der Prüfer gibt einen falschen Fehler.

## 2.6.0 (2026-12-26)

[FaazAbidi](https://github.com/FaazAbidi) made the short shoulder check, the check of every pull-out, the lights on bridges and paved streets, the tunnels without lamps and the new railings. Thank you!

### New
- **Cyclists against a one-way street.** Where a sign allows it, a cyclist may come towards you. Keep right and slow down. From your right they go first.
- **Version on the loading screen.** A small number at the bottom shows which version you play. This helps when you report a fault.
- **Frankfurt and Offenbach are one map.** Drive from one city to the other. The map loads while you drive. To practise in Frankfurt, you choose one of three areas.

### Better
- **Short shoulder check.** While you drive, the view comes back by itself after about half a second. For a new look, look ahead or press again.
- **Steady wheel while you look.** With keys, the wheel does not run back in a turn while you cannot see the road. The steering keys work as always.
- **Every pull-out counts.** The examiner wants signal, mirror and shoulder check each time you pull out, also after a stop at the kerb and after the emergency stop. *With hints* reminds you.
- **Even movement.** The steering wheel, the tyre lines on the road and people who cross no longer jerk. This helps on screens with 60, 120 and 144 Hz.
- **Menu comes earlier.** On computers with WebGPU you see the menu about 5 seconds sooner. The game prepares the street behind it. If you start at once, you see how far it is.
- **Smaller updates.** After a new version, your browser downloads only the files of the game that changed.
- **Cyclists beside you at a red light.** They come up beside you while you wait, where there is room. Let them go first when you turn right.
- **Turning right in front of a cyclist.** The examiner now also sees it when the cyclist waited beside you at the light.
- **Footbridges.** Many footbridges over rivers are there now, with a railing on both sides. Service roads over water have railings too.

### Fixed
- **Railings on wide bridges.** The railing stands at the edge of the bridge, not in the middle of it.
- **Passing a cyclist.** It is a mistake when you move back in too early and the cyclist must brake hard.
- **Paved streets at night.** On computers without WebGPU, street lamps and headlights now light up paving stones and kerbs too.
- **Car lights on bridges.** At night headlights, tail lights and brake lights now also shine on bridges, ramps and in underpasses. Your own headlights light the road there.
- **Lamps in tunnels.** No street lamp stands inside a tunnel or comes up through the bridge above the street any more.
- **Clear view at night.** White railings, lane markings and wet roads near the car no longer put a grey fog over the dashboard and bonnet.
- **Endless traffic jams.** Cars no longer turn back round a traffic island into their queue. They keep junctions free, and one starts when all wait for each other.
- **Queue behind a junction.** It now also moves on when you wait further back, for example before tram tracks.
- **Turning left at a light.** Other cars now wait inside the junction and clear it at yellow. Before, one could stand at its line for minutes, and you behind it.
- **Waiting on all four sides.** Where somebody waits in each street, one of them now starts, also with more cars or cyclists behind. Before, nobody could drive any more.
- **People at a red light.** They also wait when you stand on the stop line, and cross when your light turns green.
- **Right before left.** Where streets meet at a flat angle, two cars no longer both wait. You no longer get a mistake there although you may go first.
- **Cars at a side street.** They no longer stand in your lane where two streets run together. They also do not start and stop again when you come.
- **Trams in Frankfurt.** A tram keeps the junction free when you or another car wait on its track at red. Before, a drive could stop there for good.
- **Right of way.** You get a mistake only when somebody with priority must brake hard because of you, not because of a queue, a red light or a person. The report says who had to brake, and from which street.
- **Demo drive.** Before a right turn it stays behind a cyclist. Before, it could pass them just before the junction, and they had to brake hard.
- **Trams above a tunnel.** You no longer get a mistake for a tram or car on the street above you.
- **Slow car in front.** A parked car that pulls out in front of you now drives at a normal speed afterwards.
- **Slow bends.** Cars slow down only before a tight bend, not on the whole street. On many long streets they now drive as fast as the limit allows.
- **Time in the mock test.** The planned route is shorter, so you can also finish when you drive slowly.
- **Waiting at your line.** At some junctions another car touched you there. Now it stops when there is not enough room.
- **End of a cycle lane.** A cyclist no longer brakes hard behind you when their lane ends before a red light.
- **Tram tracks.** Cars and the demo drive wait before the tracks until there is room behind them.
- **Demo drive beside a cyclist.** It now keeps 1.5 m inside a junction too. When it must stop while it overtakes, it goes back into its lane.
- **Pulling out near a junction.** A car that comes out of another street no longer counts as "pulled out in front of traffic". There only the right of way counts.
- **Indicator.** If it jumps to the wrong side for a moment, the examiner still counts it from its start.
- **Turning left into the same street.** An oncoming car no longer brakes when you wait in the junction for it, and you get no wrong mistake.
- **Demo drive at red.** It waits for the next green when it still stands before the junction. Before, it could start on red to turn left.
- **Amber at the stop line.** You get no mistake when amber comes too late to stop and you then wait just over the line.
- **Reverse parking.** The parking space is always on a straight part of the street. In a bend it was too short, and the demo drive hit a parked car.
- **Oncoming cars keep going.** At a junction they no longer stop for you while you wait in your own lane. Before, some stopped, started again with you and had to brake hard.
- **Police car beside you.** When it cannot pass you before a junction, it now brakes and drives behind you. Before, it could drive into your lane and hit you.
- **Overtaking cyclists.** On long roads outside town, cars and the demo drive pass a cyclist again, also when there is a bridge further on.
- **Two cyclists in a row.** Other cars and the demo drive now overtake both in one go. Before, they stayed behind them for minutes.
- **Right lane that turns off suddenly.** Mock tests avoid streets where the right lane leads off only on its last few metres.
- **Practice junctions.** No street at a practice junction is closed by chance any more. Before, the lesson could not happen then.
- **Turns into short streets.** These turns are now real curves with enough room. Two cars that turn past each other no longer touch.
- **Square parking bays in Frankfurt.** Every drive now has a place to practise them. Before, some drives had none.

### Kurz auf Deutsch
- **Frankfurt und Offenbach sind eine Karte.** Fahr von einer Stadt in die andere. Die Karte lädt während der Fahrt.
- **Jedes Anfahren zählt.** Der Prüfer erwartet Blinker, Spiegel und Schulterblick bei jedem Anfahren vom Fahrbahnrand, auch nach einem Halt und nach der Gefahrbremsung. *Mit Hinweisen* erinnert dich daran.
- **Kurzer Schulterblick.** Während der Fahrt kommt der Blick nach etwa einer halben Sekunde von selbst zurück. Mit Tasten bleibt das Lenkrad in der Kurve ruhig, solange du zur Seite schaust.
- **Radfahrer überholen.** Es ist ein Fehler, wenn du zu früh wieder einscherst und der Radfahrer stark bremsen muss.
- **Gleichmäßige Bewegung.** Lenkrad, Reifenlinien auf der Straße und Fußgänger auf der Fahrbahn ruckeln nicht mehr. Das hilft bei Bildschirmen mit 60, 120 und 144 Hz.
- **Früher im Menü.** Auf Computern mit WebGPU erscheint das Menü rund 5 Sekunden früher. Das Spiel bereitet die Straße dahinter vor. Startest du sofort, siehst du, wie weit es ist.
- **Kleinere Updates.** Nach einer neuen Version lädt dein Browser nur die Dateien des Spiels, die sich geändert haben.
- **Version im Ladebildschirm.** Unten steht klein, welche Version du spielst. Das hilft, wenn du einen Fehler meldest.
- **Pflaster bei Nacht.** Auf Computern ohne WebGPU beleuchten Straßenlampen und Scheinwerfer jetzt auch Pflaster und Bordsteine.
- **Autolichter auf Brücken.** Nachts leuchten Scheinwerfer, Rücklichter und Bremslichter jetzt auch auf Brücken, Rampen und in Unterführungen. Deine Scheinwerfer beleuchten dort die Straße.
- **Laternen im Tunnel.** Keine Laterne steht mehr in einer Unterführung oder ragt durch die Brücke darüber.
- **Klare Sicht bei Nacht.** Weiße Geländer, Markierungen und nasse Straßen nah am Auto legen keinen grauen Nebel mehr über Armaturenbrett und Motorhaube.
- **Fußgängerbrücken.** Viele Fußgängerbrücken über Flüsse sind jetzt da, mit Geländer auf beiden Seiten. Auch Zufahrten über Wasser haben Geländer.
- **Geländer an breiten Brücken.** Das Geländer steht am Rand der Brücke, nicht mitten darauf.
- **Andere Autos.** Sie halten Kreuzungen frei und warten an Seitenstraßen neben deiner Fahrspur, nicht darin. An flachen Einmündungen warten nicht mehr beide. Wartet auf allen vier Seiten jemand, fährt jetzt einer los.
- **Linksabbieger an der Ampel.** Andere Autos warten jetzt in der Kreuzung und räumen sie bei Gelb. Vorher stand manchmal eines minutenlang an der Linie, und du dahinter.
- **Vorfahrt.** Es ist nur ein Fehler, wenn jemand mit Vorfahrt deinetwegen stark bremsen muss. Der Bericht sagt, wer bremsen musste und aus welcher Straße er kam.
- **Straßenbahn über dem Tunnel.** Du bekommst keinen Fehler mehr für Fahrzeuge auf der Straße über dir.
- **Langsames Auto vor dir.** Ein parkendes Auto, das vor dir ausfährt, fährt danach normal schnell weiter.
- **Zeit in der Probeprüfung.** Die geplante Strecke ist kürzer. So schaffst du sie auch, wenn du langsam fährst.
- **Enge Kurven.** Autos bremsen nur noch vor der Kurve, nicht mehr auf der ganzen Straße.
- **Radfahrende neben dir.** An einer roten Ampel fahren sie neben dir vor, wo Platz ist. Lass sie zuerst fahren, wenn du rechts abbiegst.
- **Radfahrende gegen die Einbahnstraße.** Wo ein Schild es erlaubt, kommen sie dir entgegen. Fahr rechts und langsam.
- **Zwei Radfahrende hintereinander.** Andere Autos und die Vorführfahrt überholen sie jetzt in einem Zug. Vorher blieben sie minutenlang dahinter.
- **Warten an deiner Linie.** An einigen Kreuzungen berührte dich dort ein anderes Auto. Jetzt hält es an, wenn der Platz nicht reicht.
- **Straßenbahngleise.** Autos warten davor, bis dahinter Platz ist.
- **Anfahren kurz vor einer Kreuzung.** Ein Auto aus einer anderen Straße zählt dabei nicht mehr als Fehler. Dort gilt nur die Vorfahrt.

## 2.5.0 (2026-12-25)

The richer graphics, rivers, railings and street lamps are by [FaazAbidi](https://github.com/FaazAbidi). So is a new test that compares the speed of the game with the last release. Thank you!

### New
- **Your first drive.** New players start with two minutes on an empty road: signal, mirror, shoulder check, then go. After it, a mock test *With hints* is one click away.
- **Keep driving after a failed mock test.** When the examiner stops the test, or after a crash, you can drive the rest of the route as practice. The test still counts as failed. At the end you see the mistakes of both parts.

### Better
- **Easier steering with the keyboard.** Short presses move the car sooner, and the wheel comes back faster. You stay in your lane more easily.
- **First mock test.** For new players *With hints* is on the first time. You can switch it off.
- **Fewer questions at the start.** The game asks a new player about the camera only after the first drive.
- **Richer graphics.** Wet roads shine and raindrops make rings in puddles. Lights glow at night, traffic lights have real visors, and the cockpit and car paint have more detail. Slower computers leave out the extra effects.
- **Street lamps at night.** Streets have lamps where the map says so, also living streets without a pavement. Without this information, streets in town are lit, and streets outside town and the Autobahn are dark.
- **Railings on bridges.** Bridges at street level have a railing now, for example the Untere Brücke in Bamberg.
- **Real rivers.** The water lies below the street, with quay walls in town and green banks outside. It has waves and mirrors the sky, the sun and the lamps. Islands in rivers and lakes are there too.
- **Starts faster, drives smoother.** The menu needs less than half of the download from before. People and trees come while you read it. Each picture of the drive takes less work.

### Fixed
- **Bridges over rivers.** No wall stands in the middle of a bridge any more, for example at the Marienbrücke in Bamberg. Bridges with two roads have no gap between them.
- **Search for a street.** The drive starts on the street you chose. If you cannot start there, the button says that you start nearby.

### Kurz auf Deutsch
- **Deine erste Fahrt.** Neue Spieler beginnen mit zwei Minuten auf einer leeren Straße: Blinker, Spiegel, Schulterblick, dann los. Danach führt ein Klick zur Probeprüfung *Mit Hinweisen*. Sie sind beim ersten Mal an und lassen sich ausschalten.
- **Nach einer nicht bestandenen Probeprüfung weiterfahren.** Beendet der Prüfer die Probeprüfung oder gibt es einen Unfall, fährst du den Rest der Strecke als Übung. Das Ergebnis bleibt. Am Ende siehst du die Fehler beider Teile.
- **Schönere Grafik.** Nasse Straßen glänzen, und Regentropfen ziehen Ringe in Pfützen. Lichter leuchten nachts, Ampeln haben echte Blenden, Cockpit und Autolack haben mehr Details. Langsamere Computer lassen die Extras weg.
- **Straßenlampen bei Nacht.** Straßen haben Lampen, wo die Karte es sagt, auch Spielstraßen ohne Gehweg. Fehlt die Angabe, sind Straßen im Ort beleuchtet, Straßen außerorts und die Autobahn dunkel.
- **Geländer an Brücken.** Auch Brücken auf Straßenhöhe haben jetzt ein Geländer, zum Beispiel die Untere Brücke in Bamberg.
- **Echte Flüsse.** Das Wasser liegt unter der Straße, mit Kaimauern in der Stadt und grünen Ufern draußen. Es hat Wellen und spiegelt Himmel, Sonne und Lampen. Auch die Inseln in Flüssen und Seen sind da.
- **Leichter lenken mit der Tastatur.** Kurzes Drücken wirkt früher, und das Lenkrad kommt schneller zurück. Du bleibst leichter in deiner Spur.
- **Startet schneller, fährt flüssiger.** Das Menü braucht weniger als die Hälfte des Downloads von vorher. Menschen und Bäume kommen, während du es liest. Jedes Bild der Fahrt braucht weniger Rechenzeit.
- **Straße suchen.** Die Fahrt beginnt auf der gewählten Straße. Geht das dort nicht, sagt der Knopf, dass du in der Nähe startest.

## 2.4.1 (2026-12-24)

### Changed
- **Statistics.** The question at the start and the privacy page now say that “Yes” also stores your approximate place. Players who said yes before are asked once more.

### Fixed
- **People at the kerb.** When you turn, they wait there until they may cross. Before, they walked on in front of you and other cars.

## 2.4.0 (2026-12-24)

### New
- **Paderborn and Bamberg.** You can drive in the whole city and start a mock test at the TÜV.
- **Trams.** They drive in every city that has tracks. The examiner sees if you do not let them go first, or do not wait for people at a stop.
- **Real sounds.** You hear your engine, brakes and tyres, and the cars around you from the right side.
- **Free roam fits you.** Situations that went wrong, or that you never met, come more often. Only your device keeps this.
- **Repeat a mistake.** When you drive the place again, the same traffic comes again.
- **Cyclist at a right turn.** About three of ten mock tests bring one who goes straight on. Let them go first.

### Better
- **Start at once.** The mock test begins without questions about the car.
- **Choose your city.** Find it on a map of Germany or search for it. One more click starts the drive. If your city is missing, you can ask for it.
- **Free drive.** You start in a calm street, where you stopped last time, or at a street or district that you choose.
- **Mock test.** You choose the test centre and see the area of the test. You can also stop there in a free drive and start the test. *With hints* gives you hints on the whole route.
- **Change the place in the pause.** This works in every drive.
- **Houses look their age.** Old and new houses have their own fronts. Churches, palaces and old town halls look special. One street in Offenbach has its real fronts.
- **Real trees and cobbles.** Street trees stand where real trees stand. Streets with cobbles look and feel like that.
- **Lines on the road.** Lane lines are solid before a stop line, in bends outside town and in the middle of wide roads. You may cross a solid line only to pass something that blocks your lane.
- **The examiner sees more.** Examples: a late Autobahn exit, a wrong way in a one-way street, a missing shoulder check before you pass a cyclist, and too little room beside a dashed cycle lane.

### Fixed
- **Fewer wrong mistakes.** This helps when you wait to turn left, set off while the other car stands, miss a turn, wait beyond the stop line after green, start at roadworks when a car lets you go, or join the Autobahn from a stop.
- **Long waits.** Cars take turns at lights close together, at roadworks and in bends that a bus needs. You wait for fewer red lights.
- **Traffic lights.** Streets whose ways cross no longer have green together. Other cars also stop at a red light behind very short streets.
- **Other cars.** They brake early where they give way. They no longer cross a solid line beside a cyclist, or stand in a junction between two lights. On the Autobahn they stay in the left lane while you join.
- **Bridges.** No houses stand on a bridge, and no street lamps come up through the road.
- **Picture.** Nothing is missing in the first seconds. The dashboard no longer flickers under trees.
- **Left turns between two lights.** Cars no longer wait for a queue that cannot move. This could block a whole junction.
- **Demo drive.** It brakes early, waits behind queues and slow cars, and stops before an entry lane ends. It does not overtake a cyclist when it must park soon.

### Changed
- **City button.** It opens the new map of Germany. The invented towns, Hanau and the small Offenbach are there under *More places*.
- **Clear licence.** Nobody may copy Glowlane, also not with AI tools, or train AI with it.

### Kurz auf Deutsch
- **Neue Städte.** Paderborn und Bamberg sind ganz befahrbar.
- **Straßenbahnen und echte Geräusche.** Du hörst dein Auto und den Verkehr um dich herum.
- **Einfacher Start.** Du wählst deine Stadt auf der Deutschlandkarte. Die Prüfung beginnt sofort, ohne Fragen zum Auto.
- **Schönere Straßen.** Häuser passen zu ihrem Alter, und Bäume stehen dort, wo echte Bäume stehen.
- **Freies Fahren.** Situationen, die schiefgingen, kommen öfter wieder.
- **Fairerer Prüfer.** Er sieht mehr echte Fehler und gibt weniger falsche.

## 2.3.0 (2026-12-24)

### New
- **You feel the road.** The car dips when you brake, leans in bends and moves over bumps. You can turn this off in the settings under *View*.
- **More like the real test.** The mock test starts with two short questions about the car. Then it has a calm first minute and three basic exercises.
- **Park in a bay.** You park between other cars, forwards or backwards, then drive out again.
- **Everyday traffic at the right moment.** A mock test brings up to six typical situations, for example a car from the right or people at a turn.
- **Look left and right.** In practice, a hint reminds you to look at junctions where others go first. The mock test gives you a tip at the end.
- **Accidents look serious.** You see the impact and the damage, then how fast you were. No injured people are shown.

### Better
- **Cyclists.** Other cars overtake them with enough distance. They no longer stop suddenly in a junction.
- **Other cars.** They brake smoothly, see red lights in time and let you go first where no rule decides.
- **Surprises.** Only one of three mock tests has one. In free roam, at least two minutes lie between two special situations.
- **Fair starts.** Cars, cyclists and people start where you cannot see them.
- **Right of way.** It is a mistake if somebody who goes first must brake hard or run because of you.
- **Faster and lighter.** Offenbach loads faster. Slow computers show about 10 % more pictures per second. Long drives no longer need more and more memory.

### Fixed
- **Fewer wrong mistakes.** The examiner is fairer at kerbs, at stop lines and when you must stop in a lane change.
- **Blocked junctions.** The examiner now also sees in real cities that your car blocks the cross traffic.
- **Turning cars.** They no longer block each other between two lights, or touch your car where a street splits in two.
- **Parked cars.** They no longer reach into your lane. A door opens only where you can still stop.
- **Exercises.** All areas of Frankfurt now have enough places for them, and other cars keep the emergency stop free.
- **Demo drive.** It signals in time, keeps its distance from cyclists and keeps junctions free.

### Kurz auf Deutsch
- **Du spürst die Straße.** Das Auto nickt beim Bremsen, neigt sich in Kurven und federt über Unebenheiten.
- **Näher an der echten Prüfung.** Sie beginnt mit zwei Fragen zum Auto und hat drei Grundfahraufgaben. Neu ist die Parklücke.
- **Typischer Verkehr.** Eine Prüfung bringt bis zu sechs Situationen, zum Beispiel ein Auto von rechts.
- **Andere Autos.** Sie bremsen sanft und überholen Radfahrer mit genug Abstand.
- **Fairerer Prüfer.** Er gibt weniger falsche Fehler an Bordsteinen, Haltlinien und beim Spurwechsel.

## 2.2.1 (2026-12-24)

### Better
- **Smooth menu.** The street behind the menu no longer stutters. It needs about 40 % less work.
- **Reverse is easy to find.** In free roam, stop and press the brake again. The screen shows the key.
- **Wheel and gamepad.** The hints show the pedals and buttons of your device.
- **Clear sources.** *Help › Sources* shows which data comes from which source, and its licence.

### Fixed
- **Sharp turns.** The examiner no longer thinks that you drive the wrong way in a very sharp turn.
- **Sudden queue.** If cars stop beyond a junction and you could not see it in time, it is not your mistake.
- **Dashed cycle lanes.** You may use them when you need the room. Keep away from cyclists.
- **Manual gears.** When you park backwards, the screen asks for reverse, not for first gear.
- **Low windows.** All tabs of the settings are in view.
- **Start problems.** If the game cannot start, the screen says what you can do.
- **Silent in the background.** The sound now always stops when you open another tab.

### Kurz auf Deutsch
- **Flüssiges Menü.** Die Straße hinter dem Menü ruckelt nicht mehr.
- **Rückwärtsgang.** Halte beim freien Fahren an und tritt noch einmal auf die Bremse. Der Bildschirm zeigt die Taste.
- **Fairerer Prüfer.** Er bewertet sehr scharfes Abbiegen, plötzlichen Stau und gestrichelte Radstreifen jetzt richtig.
- **Lenkrad und Gamepad.** Die Hinweise zeigen die Pedale und Knöpfe deines Geräts.
- **Einstellungen und Start.** Alle Reiter passen in niedrige Fenster. Startet das Spiel nicht, liest du, was du tun kannst.

## 2.2.0 (2026-12-23)

### Better
- **Easy first drive.** The introduction teaches one thing at a time on a quiet street. Nothing counts as a mistake.
- **Turn your head to look.** If your computer has a camera, Glowlane asks once at the start. You can also use the keys.
- **Calm view.** The picture stands still until you really turn your head. It finds the new middle if you sit differently.
- **Smooth cars.** Other cars turn in one even movement.
- **Free roam is simple.** You see the map, your start and one button. The exercises are under *Practise*.
- **Phones.** You read at once that you need a computer. You can try four situations or send yourself the link.
- **Language.** Glowlane starts in German if your browser is German, and in English if not. Your own choice always counts.
- **Statistics.** If you agreed, a drive also sends freezes, loading time and picture quality.

### Fixed
- **Cyclist beside you at a light.** You get no mistake when you both move off. Do not steer towards the cyclist.
- **Parked car that signals.** The examiner judges you only after the car starts to move.
- **Late signal.** The examiner now says “Indicated too late”, not “no signal”.
- **Sharp right turns.** Cars no longer swing out to the left first.
- **U-turns.** The examiner now wants the left signal and the left lane.
- **New street from the pause.** The car stays there and the examiner speaks again.
- **Menu.** The street behind it moves evenly, and every menu fits a low window.
- **Mirrors.** They show the new street at once and no longer slow down the start.
- **Consent for statistics.** Your answer counts at once, in all open tabs.

### Kurz auf Deutsch
- **Leichte erste Fahrt.** Die Einführung zeigt eins nach dem anderen.
- **Umsehen mit dem Kopf.** Hast du eine Kamera, fragt Glowlane dich am Start. Tasten gehen auch.
- **Fairer Prüfer.** Bei Radfahrern neben dir, blinkenden parkenden Autos und spätem Blinken urteilt er richtig.
- **Ruhigeres Bild** im Menü, beim Blick und in Kurven.
- **Am Handy** liest du sofort, dass du einen Computer brauchst.
- **Sprache.** Mit deutschem Browser startet Glowlane auf Deutsch, sonst auf Englisch.

## 2.1.1 (2026-12-23)

### Better
- **Free roam or mock test.** The home screen shows both side by side. You choose the start after that.

### Fixed
- **Trees.** The leaves are bright and clear again.
- **Street lamps.** The lamp heads shine again at night.
- **Mirrors.** They move smoothly again.
- **Sharp picture.** It stays sharp after a short busy moment, also in the next drive.
- **Even turns.** The car and your view turn smoothly.
- **Links to a drive.** On a phone, they open the start page. *Send the link to your computer* keeps the drive.
- **Sources.** Help shows the Mapillary logo and link for the real traffic signs.

## 2.1.0 (2026-12-22)

### New
- **Free roam.** Pick a street and a direction on the city map and drive where you like. Mistakes are still shown.
- **Start page.** Try four situations before you load the simulator. It is now at `drive.html`; old links still work.
- **Typical situations at real junctions.** What often leads to accidents there now happens while you arrive, a little different each time.
- **Practise by topic.** A session takes you to three to five real places, for example roundabouts or left turns.
- **Drive your mistakes again.** After a mock test, one button takes you back to each place.
- **Receipt.** Save or share your mistakes. A link lets a friend drive the same route.
- **Where you are.** The screen in the car names the street, and in Offenbach the part of town.

### Better
- **Mock test.** It takes up to 30 minutes and a new way each time. Four in ten tests in Offenbach use the Autobahn.
- **Frankfurt.** Kalbach and Rebstock now have a full mock test.
- **Directions in time.** The examiner speaks about eight seconds before the junction.
- **Lane in time.** The examiner names the lane if time is short. A late direction never counts against you.
- **Calmer routes.** A mock test no longer sends you across several lanes right after a turn.
- **Real rules.** The cities follow the mapped turn bans, signs, speed limits and roundabouts.
- **Traffic.** Cars keep junctions free, nobody appears in front of you, and others look out for you.
- **Real look.** Cyclists, number plates, rear lights, trees and lawns look more natural.
- **One design.** Menus and directions use the letters of German road signs.
- **Home screen.** It starts with the introduction for new drivers.

### Fixed
- **No freezing at the start of a drive.** Frankfurt also loads faster.
- **Indicator.** It stays on until the car has really turned.
- **Signal and shoulder check.** About three seconds before the turn is enough. The hint comes at the right moment.
- **Reversing.** The keyboard keeps walking pace, you can look out of the rear window, and the key for reverse stays visible.
- **Right mirror.** A small picture of it is always in view.
- **Roundabouts.** Cars that enter wait for you.
- **Other cars.** They wait for a gap before they change lanes or turn into a narrow street.
- **Fairer examiner.** Stopping up to three metres before the line is right. Driving in the middle of the lane is never a kerb mistake.
- **Emergency vehicles.** If you hold one up although there was room, it is a small mistake.
- **Right of way.** A standing car that suddenly starts no longer gives you a mistake.
- **Bridges.** The car and the people stay at the right height.
- **Pause.** The drive pauses when you change the tab. The result is not lost, and *Restart exercise* always works.
- **Lost 3D graphics.** The loading screen says what helps and when you can load again.
- **Small repairs.** The demo drive passes nobody on the right on the Autobahn, and exercises end without the words for a test.
- **Privacy.** The page says exactly what stays in your browser after a “No”.

## 2.0.0 (2026-12-22)

### New
- **Real junctions.** Practise at places in Offenbach and Frankfurt where people had accidents, with one hint for each.
- **Life on the pavement.** People walk, talk and wait for the bus. Busy streets have more people.
- **Real zebras and bus stops.** In Offenbach they stand at their real places, with the real names and lines.
- **Real traffic.** Main roads are busy, side streets are quiet, and more people cycle where they do in the city.
- **Delivery vans.** A van sometimes blocks your lane. Pass it with room, or let others go first.
- **People who run for the bus.** They cross the road only if you can still stop.
- **Loading screen.** It shows the real place and says if something goes wrong.
- **Sources.** One list in the menu names all of them.

### Better
- **Mock test that fits its time.** If you are late, the examiner leaves out parts and the report names them.
- **Emergency stop.** You get a second try. It comes only on a clear road at about 30 km/h.
- **Clear result.** You see the verdict, the reason and the next exercise first.
- **Simple menus.** The home screen has one main button. Mouse, keyboard and screen reader work.
- **Free view of the road.** One card shows the way, one line shows the next step, and one card shows a mistake.
- **Hints like the examiner.** Mirror, indicator, shoulder check: hints and examiner use the same rule.
- **Camera later.** You drive first. The camera is offered after that.
- **Place of a mistake.** The result names the street and the nearest crossing.
- **Keys.** Settings warns you if a key is already in use.
- **Speed.** You get a warning above 3 km/h too fast. Much too fast for three seconds ends the test.
- **Stricter and more exact examiner.** It checks full stops, roundabout signals, distance to cyclists, buses with hazard lights and emergency vehicles.
- **German house fronts.** The streets have old, new, brick and office buildings, and light in the windows.
- **Night and rain.** Lamps and wet roads look right on all graphics cards.
- **Slow computers.** The game finds out what is slow, keeps an even picture and remembers the best quality for a week.

### Fixed
- **Bus.** It now serves the next stop in front of you.
- **Other drivers.** They see you in time and brake when you turn into their way.
- **Double junctions.** Two near traffic lights now work together.
- **Fairer examiner.** No mistake when others brake for their own line, at fair amber, on very short streets or at narrow places.
- **Bridges.** You cannot crash with a car above you.
- **Parking.** Waiting for traffic is right, and the task works at the edge of the map.
- **Demo drive.** It no longer starts on amber and slows down in bends.
- **End of the test.** No strange direction comes any more.
- **Left mirror.** It moves on slow computers too.
- **Picture.** Lines in the sky, on the front pillar and across zebras are gone. The direction card covers no traffic light.

## 1.10.0 (2026-12-22)

### New
- **Real ground and trees.** Lawns, paving and Frankfurt's street trees follow aerial photographs and the city's tree list.
- **Frankfurt skyline.** The towers stand at their real place and height.
- **Recorded sounds.** Tyres, rain, wind, birds and bus sound real. They get quieter when the examiner speaks.

### Better
- **Steering and braking.** The wheel answers faster at low speed, and the car rocks gently after a stop.
- **Smooth picture.** Drives are even on fast screens and on weak computers.
- **Light.** Colours are clearer and houses more varied.

## 1.9.0 (2026-12-21)

### New
- **Frankfurt am Main.** Drive at TÜV Kalbach, TÜV Rebstock and in the Innenstadt.
- **Introduction of two minutes.** You can skip it and go to the mock test or the Practice Map.
- **Direct steering.** The keyboard help is off by default. You always control the wheel.
- **Cyclists.** Keep 1.5 m distance in town and 2 m outside. Look before you cross a cycle lane.
- **Your right of way.** It is a mistake to give it up without a reason.
- **Licence.** The project is now source-available. All rights are reserved.

### Better
- **Head tracking.** It starts with one click, reacts faster and no longer drifts. Keys work at any time.
- **Cockpit.** The wheel turns smoothly. You can show or hide the hands.
- **Lanes and kerbs.** Lanes get wider and narrower softly. Very light touches of the kerb no longer count.
- **Traffic.** Cars signal before they pull out. Sudden dangers are less frequent.
- **Street look.** Roads, walls, benches and clothes look more real.
- **Voice.** No robot voice speaks over the lesson cards.

## 1.8.0 (2026-12-15)

- **Keyboard steering.** It follows tight turns better, and the help slows down in bends.
- **Tyre paths.** Press G to show or hide them.
- **Earlier directions.** If you cannot change the lane in time, the examiner plans a new way.
- **WebGPU graphics.** New browsers use them; other browsers use WebGL.
- **Offenbach.** It has more building details, shop signs, road markings and people.
- **For developers.** You can build a preview of any city on your computer.

## 1.7.1 (2026-12-09)

- **Free road.** Traffic lights, signs, lamps, paths and grass no longer stand or lie on the road.
- **Bridges and ramps.** They are smooth, and the A 3 has three lanes after the Hanau exit.
- **Turning cars.** They no longer hit you while you wait at the line.
- **Keyboard help.** It no longer takes a wrong turn.
- **For developers.** The test bot drives in the city.

## 1.7.0 (2026-12-09)

The whole city of Offenbach is now the only town in the menu (Beta). Old links to other towns still work.

### New
- **Real lanes and signs.** They come from OpenStreetMap and Mapillary, with turn arrows and 30 zones.
- **Bridges in 3D** on the A 3 and the A 661.
- **New routes to the west.** If you miss the A 3 exit, you drive to the next one and back.
- **Edge of the map.** The examiner tells you to turn round.
- **No webcam needed.** You can check mirrors and shoulders with the keys.
- **Faster loading.** The city loads in parts.

### Better
- **Weather and light.** Blue sky, clear shadows, haze, wet roads and street lamps look real.
- **Cars, trees and cockpit.** They have rounder shapes and softer light.

### Fixed
- **Autobahn.** Speeding up on the ramp is no mistake.
- **Bridges.** Traffic no longer hits you after a bridge.
- **Graphics and examiner.** Several mistakes are repaired (#57, #61, #62).

## 1.6.0 (2026-12-09)

### New
- **Driving help for the keyboard.** Strong, Light or Off. Strong keeps the car in its lane; you still decide everything.
- **Whole city of Offenbach (Beta).** All streets, real buildings and a mock test with the Autobahn.

### Fixed
- **Fair looks.** A look just before you start, turn or change lanes counts. A quick look with the camera counts too.
- **Tight corners.** Your tyres have more room.
- **Yard of the test centre.** The whole yard counts as road.

## 1.5.0 (2026-12-07)

- **Keyboard steering help.** It keeps you away from the kerb and helps in turns. The examiner judges as before.

## 1.4.0 (2026-12-07)

The simulator has a new name: **Glowlane**.

### New
- **Real towns.** Drive in Offenbach and Hanau with real streets, buildings and test centres.
- **Queue behind a junction.** Wait until there is room for your car, also on green (§ 11 StVO).
- **Sign traps.** The examiner sometimes names a closed road. The sign counts more: take another way.
- **Loading screen and setup.** A picture of the town and three short steps start your first visit.
- **Sounds.** The menu has music, and emergency vehicles have a siren.
- **Car body.** It leans in bends and moves when you brake.

### Changed
- **Real kerbs.** They are high, and low at driveways and crossings. Driving over a high kerb ends the test.
- **More traffic.** It stays around you: busy on main roads, quiet in 30 zones.
- **Easier keyboard.** Steering is faster at junctions and braking is softer. Shift brakes fully.
- **Camera required.** Looks counted only with a real turn of the head (until 1.7.0).
- **One language at a time.** Choose German or English.
- **New menus.** All screens have one look and work with the keyboard. You choose the town in the menu.
- **One mode.** Practice and test drive are one mode without a map.
- **Clear signs on the screen.** Mistakes, directions and keys have large icons and short words.
- **Bends.** Other cars slow down, and parked cars leave them free.

### Fixed
- **Traffic.** Cars no longer block each other, appear next to people or take your right of way while you wait.
- **Emergency vehicles.** They pass you properly or stay behind you.
- **Indicator.** It goes off only after a real turn.
- **Off the road.** The car is put back on its lane and the drive goes on.
- **Fair shoulder check** on curved streets.
- **Real towns.** Turns that no car can drive are gone, and no house stands on the road.
- **Statistics question.** “Yes” and “No” look the same.
- **Menus and signs.** Screens no longer cover each other, and the sign for a priority road that turns is complete.

### Removed
- **Old practice mode** with speed limiter and speed help, and the settings for it.

## 1.3.1 (2026-11-22)

- **Quieter town.** The voices at shops and at the school are gone. They sounded unnatural.

## 1.3.0 (2026-11-22)

- **Real voices** outside the shops, from a recording.
- **Sound from the right side.** With headphones you hear where cars and bells are.
- **Less data.** No screen recordings and no feature switches any more.

## 1.2.0 (2026-11-19)

- **Light.** Day, night, fog and mirrors look right together.
- **Earlier directions.** Two near turns share one sentence.

## 1.1.1 (2026-11-19)

- **Right of way.** Cars no longer stop for you without a reason, and you get no mistake for it.

## 1.1.0 (2026-11-19)

- **New logo and colours.** All texts are easy to read.
- **Show the webcam.** A small picture can show the head tracking. It is never saved or sent.
- **Town sounds.** Hear birds, trams, buses and church bells around you.
- **Computers and tablets only.** A phone shows a link to copy.
- **Car sound.** The engine is brighter, wind and road are quieter. *Sound off* also turns off the examiner.
- **Driving too slowly.** The examiner now sees it, also in 30 zones, and accepts good reasons.

## 1.0.1 (2026-11-18)

- **One voice.** The examiner has the same recorded voice for every sentence.
- **Reversing.** The exercise no longer gets stuck behind waiting cars.

## 1.0.0 (2026-11-18)

The first release.

### New
- **Test centre.** Your drive starts in a parking bay and ends near it.
- **Four kinds of town.** Small town, old town, village and suburb.
- **Different drives.** Time, weather and traffic change each time.
- **Real traffic signs** from the official German catalogue, also with conditions such as “bei Nässe” (when wet).
- **Right-of-way situations.** Several road users reach a junction together with you.
- **Basic tasks.** Turning round, reversing round a corner, parallel parking and the emergency stop.
- **People on foot.** They go first when you turn into their street (§ 9 StVO).
- **Lane guide** at traffic lights with a left-turn lane.
- **Touch controls** for tablets and phones.
- **Statistics only with your consent,** and a privacy page.
- **Play in the browser.** The game is on GitHub Pages.

### Changed
- **Driving feel.** Grip, steering, brakes and sounds act more like a real car.
- **For developers.** Vite, type checks, one code style and no comments in code.

### Fixed
- **Kerb.** A light touch is a small mistake.
- **Red arrow.** The examiner checks the light of the way that you really take.
- **Emergency stop.** Your reaction time starts at the first touch of the brake.
- **Demo drive.** It looks into the mirrors and slows down for buses.
- **Houses.** They no longer stand inside each other or flicker.
- **After a crash.** The examiner speaks again when you drive on.

## Foundation (2026-11-17)

The first code, not a release.

- **Four modes:** exam, practice, free driving and demonstration, in generated towns with an Autobahn.
- **Examiner** with spoken directions and a report like the official form.
- **Head tracking** with any webcam.
- **Tests and tools** for developers, for example the live drive log (`?live`).
