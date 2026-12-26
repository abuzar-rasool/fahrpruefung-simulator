const TIPS = {
  red: [
    'Bei Rot vor der Haltlinie anhalten. Schon beim Heranfahren auf die Ampel achten und bremsbereit sein.',
    'Stop before the line on red. Watch the light early as you approach and be ready to brake.',
  ],
  yellow: [
    'Gelb heißt: anhalten, wenn es gefahrlos möglich ist. Nur weiterfahren, wenn du nicht mehr sicher bremsen kannst.',
    'Amber means stop if you safely can. Only continue if you can no longer brake safely.',
  ],
  stop: [
    'Am Stoppschild müssen die Räder an der Haltlinie vollständig stehen. Danach erst vortasten.',
    'At a stop sign the wheels must come to a complete halt at the line. Only then creep forward.',
  ],
  rvlfast: [
    'Ohne Schilder gilt „rechts vor links“. Fahre mit höchstens 15 bis 20 km/h heran, schau nach rechts und sei bremsbereit.',
    'With no signs, traffic from the right has priority. Approach at 15-20 km/h at most, look right and be ready to brake.',
  ],
  yieldfast: [
    'Bei „Vorfahrt gewähren“ langsam heranfahren, damit du anhalten kannst, wenn jemand kommt.',
    'At a give-way sign approach slowly so you can stop if someone is coming.',
  ],
  rbfast: [
    'Vor dem Kreisverkehr auf etwa 20 km/h verzögern. Fahrzeuge im Kreis haben Vorfahrt.',
    'Slow to about 20 km/h before the roundabout. Vehicles already on it have priority.',
  ],
  rbind: [
    'Beim Einfahren in den Kreisverkehr wird nicht geblinkt. Für die erste Ausfahrt direkt nach dem Einfahren rechts blinken.',
    'Do not indicate when entering a roundabout. For the first exit, signal right immediately after entering.',
  ],
  rbexit: [
    'Vor deiner Ausfahrt rechts blinken, sobald du an der Ausfahrt davor vorbei bist.',
    'Indicate right before your exit, as soon as you have passed the exit before it.',
  ],
  ind: [
    'Reihenfolge beim Abbiegen: Innenspiegel, Außenspiegel, blinken (mindestens 3 Sekunden oder etwa 30 m vorher), Schulterblick, dann abbiegen.',
    'Order for turning: interior mirror, door mirror, indicate (at least 3 seconds or about 30 m before), shoulder check, then turn.',
  ],
  mir: [
    'Vor jedem Abbiegen, Bremsen und Spurwechsel in Innen- und Außenspiegel schauen.',
    'Check the interior and door mirrors before every turn, braking and lane change.',
  ],
  sh: [
    'Der Schulterblick deckt den toten Winkel ab. Rechts achtest du damit auf Radfahrer, links auf Überholer. Schau kurz, bevor du lenkst: Beim Schulterblick siehst du die Straße vor dir nicht.',
    'The shoulder check covers the blind spot: cyclists on the right, overtaking vehicles on the left. Take a short look before you steer: during the look you cannot see the road ahead.',
  ],
  indon: [
    'Nach dem Fahrstreifenwechsel oder Abbiegen prüfen, ob der Blinker aus ist – nach kleinen Lenkbewegungen stellt er sich nicht selbst zurück.',
    'After a lane change or turn, check that the indicator is off – small steering movements do not cancel it.',
  ],
  indwrong: [
    'Blinker nur setzen, wenn du wirklich abbiegst, und danach wieder ausschalten.',
    'Only indicate when you really are turning, and cancel it afterwards.',
  ],
  indside: [
    'Vor dem Abbiegen prüfen, ob der Blinker zur richtigen Seite zeigt. Ein Blinker zur falschen Seite täuscht die anderen und ist gefährlich.',
    'Before you turn, check that the indicator shows the correct side. An indicator to the wrong side misleads others and is dangerous.',
  ],
  indearly: [
    'Liegt vor deiner Abzweigung noch eine Einfahrt auf derselben Seite, erst nach dieser Einfahrt blinken. Sonst denken die anderen, du biegst schon dort ab.',
    'If there is a driveway on the same side before your turn, indicate only after you pass it. If not, others think that you turn there.',
  ],
  posL: [
    'Zum Linksabbiegen rechtzeitig zur Fahrbahnmitte einordnen (Spiegel, Blinker, Schulterblick), nicht am rechten Rand bleiben. So kann der Verkehr hinter dir rechts vorbeifahren.',
    'To turn left, move over towards the centre of the road in good time (mirror, indicator, shoulder check). Do not stay at the right edge. Then the traffic behind you can pass on the right.',
  ],
  posR: [
    'Zum Rechtsabbiegen rechts eingeordnet bleiben und nicht nach links ausholen. Sonst kann ein Radfahrer oder ein anderes Auto rechts neben dich kommen.',
    'To turn right, stay to the right and do not swing out to the left. If you do, a cyclist or another car can come up on your right.',
  ],
  vbspeed: [
    'Im verkehrsberuhigten Bereich Schritttempo fahren, etwa 7 km/h.',
    'Drive at walking pace in traffic-calmed areas, about 7 km/h.',
  ],
  speed: [
    'Vor dem Schild abbremsen. Bei einer Tempowarnung sofort langsamer werden.',
    'Slow before the sign. Reduce speed immediately if you see a speed warning.',
  ],
  lat: [
    'Vor der Kurve bremsen, nicht in der Kurve. Beim Abbiegen etwa 10 bis 20 km/h.',
    'Brake before the bend, not in it. Turn at junctions at about 10-20 km/h.',
  ],
  slow: [
    'Wer ohne Grund viel zu langsam fährt, behindert andere. Fahre zügig bis zur erlaubten Geschwindigkeit, wenn die Straße frei ist.',
    'Driving far too slowly for no reason holds others up. On a clear road drive briskly up to the limit.',
  ],
  kerb: [
    'Halte etwa einen halben Meter Abstand zum Bordstein, auch beim Heranfahren zum Rechtsabbiegen und beim Anhalten. Beim Rechtsabbiegen nicht zu früh einlenken: erst wenn die Vorderräder auf Höhe der Ecke sind, dann zügig einschlagen. Wer über den hohen Bordstein auf den Gehweg fährt, hat die Prüfung nicht bestanden.',
    'Keep about half a metre from the kerb, also when moving over to turn right and when stopping. When turning right do not steer in too early: start when the front wheels reach the corner, then turn briskly. Driving up the high kerb onto the pavement fails the test.',
  ],
  kerbLow: [
    'Über einen abgesenkten Bordstein an einer Einfahrt nur in Schrittgeschwindigkeit fahren, vorher blinken und auf Fußgänger und Radfahrer auf dem Gehweg achten.',
    'Cross the lowered kerb of a driveway at walking pace only, indicate first, and watch for people walking or cycling on the pavement.',
  ],
  kerbRamp: [
    'Die Absenkungen an Kreuzungen und Zebrastreifen sind für Fußgänger, Rollstühle und Räder. Nie mit dem Auto darüber fahren. Beim Rechtsabbiegen nicht zu früh einlenken.',
    'The lowered kerbs at junctions and zebra crossings are for people on foot, wheelchairs and bikes. Never drive over them. When turning right do not steer in too early.',
  ],
  solid: [
    'Eine durchgezogene Linie darfst du nicht überfahren, auch nicht mit einem Rad. Ordne dich ein, solange die Linie noch gestrichelt ist. Bist du zu spät, bleib in deinem Fahrstreifen und folge seinem Pfeil.',
    'You may not cross a solid line, not even with one wheel. Choose your lane while the line is still dashed. If you are too late, stay in your lane and follow its arrow.',
  ],
  wrong: [
    'Es gilt das Rechtsfahrgebot: möglichst weit rechts auf deiner Fahrbahnhälfte bleiben.',
    'Keep to the right: stay on your own half of the road.',
  ],
  bikelane: [
    'Der Radfahrstreifen (durchgezogene Linie) darf nicht befahren werden.',
    'You may not drive on a cycle lane marked with a solid line.',
  ],
  advisory: [
    'Der Schutzstreifen (gestrichelte Linie) gehört zur Fahrbahn. Du darfst nur bei Bedarf darauf fahren, zum Beispiel für Gegenverkehr, und nur wenn kein Radfahrer dort ist. Halten ist dort verboten.',
    'An advisory cycle lane (dashed line) is part of the road. Drive on it only when you need the room, for example for oncoming traffic, and only when no cyclist is there. You may not stop on it.',
  ],
  bikegap: [
    'Radfahrer nur mit ausreichendem Seitenabstand überholen: innerorts mindestens 1,5 m, außerorts mindestens 2 m (§ 5 Abs. 4 StVO). Das gilt auch neben einem Schutzstreifen (gestrichelte Linie). Reicht der Platz nicht, dahinter bleiben – Warten ist kein Fehler. Kommt dir in einer Einbahnstraße ein Radfahrer entgegen: rechts halten und langsam vorbeifahren.',
    'Pass cyclists only with enough side clearance: at least 1.5 m in town and 2 m outside town. This also applies beside an advisory cycle lane (dashed line). If there is no room, stay behind – waiting is never a fault. When a cyclist comes towards you in a one-way street, keep right and pass slowly.',
  ],
  bikecut: [
    'Nach dem Überholen erst wieder einordnen, wenn du den Radfahrer ganz im Innenspiegel siehst. Dabei nicht bremsen. Kurz vor einer Kreuzung lieber hinter ihm bleiben.',
    'After passing, move back in only when you see the whole cyclist in the inside mirror. Do not brake while you do it. Close to a junction it is better to stay behind.',
  ],
  bikecross: [
    'Bevor du auf oder über einen Radstreifen fährst (z. B. zum Anhalten am Rand), erst in den Spiegel und dann über die rechte Schulter schauen. Radfahrer kommen oft schnell von hinten.',
    'Before you move onto or across the cycle lane (for example to stop at the kerb), check the mirror and then look over your right shoulder. Cyclists often come up fast from behind.',
  ],
  bikeout: [
    'Vor dem Ausscheren zum Überholen eines Radfahrers: Spiegel, Schulterblick links, dann erst nach links ziehen – mit ausreichendem Seitenabstand.',
    'Before pulling out to pass a cyclist: mirror, left shoulder check, and only then move left – with enough side clearance.',
  ],
  follow: [
    'Faustregel: halber Tacho in Metern. Bei 50 km/h also 25 m, bei 100 km/h 50 m.',
    'Rule of thumb: half your speed in metres. 25 m at 50 km/h, 50 m at 100 km/h.',
  ],
  row: [
    'Vorfahrt klären, bevor du einfährst: Wer kommt von rechts, wer kommt entgegen, wer ist auf der Vorfahrtstraße? Im Zweifel warten.',
    'Sort out priority before you enter: who comes from the right, who is oncoming, who is on the priority road? If in doubt, wait.',
  ],
  pedturn: [
    'Beim Abbiegen haben Fußgänger Vorrang, die die Straße überqueren, in die du einbiegst – auch ohne Zebrastreifen (§ 9 Abs. 3 StVO). Schon vor dem Abbiegen nach ihnen schauen, Schritttempo und anhalten, bis sie drüben sind.',
    'When you turn, pedestrians crossing the street you turn into have priority, even without a zebra crossing (§ 9 (3) StVO). Look for them before you turn, slow to walking pace and stop until they are across.',
  ],
  rowH: [
    'Fahre nur ein, wenn der andere weder bremsen noch ausweichen muss. Die Lücke muss groß genug sein.',
    'Only pull out if the other driver need not brake or swerve. The gap must be big enough.',
  ],
  lookout: [
    'Grün heißt nicht, dass die Kreuzung leer ist. Schau vor dem Losfahren links und rechts, ob noch jemand kreuzt.',
    'Green does not mean the junction is empty. Before you go, look left and right for anyone still crossing.',
  ],
  abcut: [
    'Auf der Autobahn hat der durchgehende Verkehr Vorfahrt. Lücke im Spiegel suchen, Schulterblick, dann zügig einfädeln.',
    'On the Autobahn through traffic has priority. Find a gap in the mirror, shoulder check, then merge briskly.',
  ],
  pullcut: [
    'Beim Anfahren hat der fließende Verkehr Vorrang. Erst fahren, wenn die Fahrbahn hinter dir frei ist.',
    'Moving traffic has priority when you pull out. Go only when the road behind is clear.',
  ],
  zebra: [
    'Am Zebrastreifen haben Fußgänger Vorrang. Langsam heranfahren und anhalten, wenn jemand über die Straße will.',
    'Pedestrians have priority at a zebra crossing. Approach slowly and stop if someone wants to cross.',
  ],
  pednear: [
    'In Wohngebieten jederzeit mit Kindern rechnen. Tempo 30 nicht ausreizen, wenn die Sicht schlecht ist.',
    'Expect children at any time in residential streets. Stay below 30 if you cannot see well.',
  ],
  lcInd: [
    'Fahrstreifenwechsel: Spiegel, blinken, Schulterblick, dann wechseln. Den Blinker mindestens zwei Sekunden vorher setzen.',
    'Lane change: mirrors, indicate, shoulder check, then move. Indicate at least two seconds beforehand.',
  ],
  lcMir: [
    'Vor dem Fahrstreifenwechsel in Innen- und Außenspiegel schauen.',
    'Check the interior and door mirror before changing lanes.',
  ],
  lcSh: [
    'Unmittelbar vor dem Wechsel der Schulterblick: Im toten Winkel kann ein Fahrzeug sein.',
    'Shoulder check just before you move: a vehicle may be in the blind spot.',
  ],
  mergeslow: [
    'Den Einfädelungsstreifen zum Beschleunigen nutzen, bis du etwa so schnell bist wie der Verkehr rechts.',
    'Use the slip road to accelerate until you roughly match the traffic in the right lane.',
  ],
  exitslow: [
    'Erst auf dem Ausfädelungsstreifen bremsen, nicht schon auf der Autobahn.',
    'Brake on the exit lane, not while still on the main carriageway.',
  ],
  shoulder: ['Der Seitenstreifen ist nur für Notfälle da.', 'The hard shoulder is for emergencies only.'],
  auxend: [
    'Auf dem Beschleunigungsstreifen zügig beschleunigen und rechtzeitig in eine Lücke einfädeln, bevor er endet.',
    'Speed up on the acceleration lane and merge into a gap before it ends.',
  ],
  gore: [
    'In den Ausfädelungsstreifen erst wechseln, wo die Linie unterbrochen ist; Sperrfläche und durchgezogene Linie nie überfahren.',
    'Change into the exit lane only where the line is broken; never cross the hatched area or the solid line.',
  ],
  keepR: [
    'Auf der Autobahn rechts fahren. Links nur zum Überholen.',
    'Keep right on the Autobahn. The left lane is for overtaking only.',
  ],
  passR: [
    'Überholt wird links. Rechts vorbeifahren ist auf der Autobahn verboten.',
    'Overtake on the left. Passing on the right is forbidden on the Autobahn.',
  ],
  abslow: [
    'Auf der Autobahn zügig fahren, wenn es frei ist: etwa 100 bis 130 km/h.',
    'Drive briskly on the Autobahn when it is clear: about 100-130 km/h.',
  ],
  abfast: [
    'Ohne Tempolimit sind 130 km/h empfohlen. Passe dein Tempo an Sicht und Verkehr an.',
    'On unrestricted stretches, 130 km/h is recommended. Adapt to visibility and traffic.',
  ],
  pull: [
    'Vor jedem Anfahren vom Fahrbahnrand und nach der Gefahrbremsung: Spiegel, links blinken, Schulterblick links, dann losfahren.',
    'Every time you pull out from the kerb, and after the emergency stop: mirrors, indicate left, shoulder check left, then go.',
  ],
  gb: [
    'Gefahrbremsung: Bremse sofort und mit voller Kraft durchtreten und bis zum Stillstand halten. Das ABS regelt.',
    'Emergency stop: hit the brake at once with full force and hold it until the car has stopped. ABS does the rest.',
  ],
  parkInd: [
    'Vor dem Anhalten am Fahrbahnrand: Spiegel, rechts blinken, dann langsam heranfahren.',
    'Before pulling over: mirrors, indicate right, then roll gently to the kerb.',
  ],
  narrow: [
    'Steht das Hindernis auf deiner Seite, hat der Gegenverkehr Vorrang. Vor dem Hindernis warten, bis frei ist, dann Spiegel, links blinken, Schulterblick und mit etwa 1 m Seitenabstand vorbeifahren.',
    'If the obstacle is on your side, oncoming traffic has priority. Wait before it until the road is clear, then mirrors, indicate left, shoulder check and pass with about 1 m of room at the side.',
  ],
  bus: [
    'Hat ein Bus an der Haltestelle das Warnblinklicht an, darfst du nur mit Schrittgeschwindigkeit vorbeifahren. Das gilt auch für den Gegenverkehr. Ohne Warnblinklicht fährst du vorsichtig und bremsbereit vorbei.',
    'If a bus at a stop has its hazard lights on, you may pass only at walking pace. That also applies to oncoming traffic. Without hazard lights you pass with care, ready to brake.',
  ],
  tramrow: [
    'Über Gleise abbiegen heißt: Straßenbahnen aus beiden Richtungen durchlassen, auch bei Grün (§ 9 Abs. 3 StVO). Vor den Gleisen warten, Spiegel und Schulterblick, dann erst fahren.',
    'Turning across tracks means letting trams from both directions through, even on green (§ 9 (3) StVO). Wait before the tracks, check mirrors and shoulder, and only then go.',
  ],
  tramstop: [
    'Steigen Fahrgäste auf der Fahrbahn ein oder aus, darfst du rechts nur mit Schrittgeschwindigkeit vorbeifahren und musst sie durchlassen, notfalls warten (§ 20 Abs. 2 StVO).',
    'While passengers get on or off in the road, you may pass on the right only at walking pace and must let them through, waiting if needed (§ 20 (2) StVO).',
  ],
  tramleft: [
    'Straßenbahnen werden rechts überholt. Links geht es nur, wenn die Gleise zu weit rechts liegen oder in Einbahnstraßen (§ 5 Abs. 7 StVO).',
    'Overtake trams on the right. The left is allowed only if the tracks lie too far to the right, or in one-way streets (§ 5 (7) StVO).',
  ],
  tramblock: [
    'Stockt der Verkehr hinter den Gleisen, warte davor. Fahre erst, wenn dein Auto dahinter ganz Platz hat (§ 11 Abs. 1 StVO).',
    'If traffic is backed up beyond the tracks, wait before them. Go only when your whole car fits on the far side (§ 11 (1) StVO).',
  ],
  rail: [
    'Bei rotem Blinklicht oder sich senkender Schranke vor dem Andreaskreuz anhalten.',
    "Stop before the St Andrew's cross when the red light flashes or the barrier is coming down.",
  ],
  siren: [
    'Blaulicht und Martinshorn zusammen heißen: sofort freie Bahn schaffen. Tempo herausnehmen, blinken, so weit wie möglich rechts fahren und notfalls anhalten. Auf der Autobahn bei Stau die Rettungsgasse bilden: linker Fahrstreifen nach links, alle anderen nach rechts.',
    'Blue lights with siren mean: make way at once. Ease off, indicate, move as far right as you can and stop if needed. In a jam on the Autobahn form the emergency corridor: left lane moves left, all others move right.',
  ],
  pullout: [
    'Blinkt ein parkendes Auto links oder sitzt jemand am Steuer, kann es jeden Moment ausparken. Fuß vom Gas, bremsbereit sein und Abstand lassen.',
    'A parked car that indicates left or has a driver in it may pull out at any moment. Come off the gas, cover the brake and leave room.',
  ],
  ball: [
    'Rollt ein Ball auf die Straße, kommt meist ein Kind hinterher. Sofort bremsen, auch wenn du noch niemanden siehst.',
    'When a ball rolls onto the road a child usually follows. Brake at once, even if you cannot see anyone yet.',
  ],
  bikefollow: [
    'Hinter Radfahrern Abstand halten. Überholen nur, wenn innerorts 1,5 m Seitenabstand möglich sind – sonst geduldig dahinter bleiben. In der Fahrradstraße geben Radfahrer das Tempo vor.',
    'Keep your distance behind cyclists. Overtake only if you can leave 1.5 m in town – otherwise stay patiently behind. In a cycle street cyclists set the pace.',
  ],
  lights: [
    'Bei Dämmerung, Dunkelheit, Regen oder schlechter Sicht das Abblendlicht einschalten – das Tagfahrlicht reicht nicht, weil die Rückleuchten dunkel bleiben.',
    'Switch on dipped headlights at dusk, in the dark, in rain or poor visibility – daytime running lights are not enough because the rear lights stay off.',
  ],
  wiper: [
    'Bei Regen die Scheibenwischer einschalten und den Abstand vergrößern: der Bremsweg ist auf nasser Straße deutlich länger.',
    'Switch the wipers on in rain and leave more room: braking distances are much longer on a wet road.',
  ],
  stall: [
    'Beim Anfahren: Kupplung bis zum Schleifpunkt kommen lassen, etwas Gas geben, dann langsam weiter loslassen. Vor dem Anhalten Kupplung treten.',
    'Moving off: bring the clutch up to the bite point, add a little gas, then release slowly. Press the clutch before you stop.',
  ],
  hirev: [
    'Früh hochschalten spart Kraftstoff: etwa bei 2000 Umdrehungen. Faustregel: 2. Gang ab 10, 3. ab 30, 4. ab 40, 5. ab 50 km/h.',
    'Change up early to save fuel, at about 2000 rpm. Rule of thumb: 2nd from 10, 3rd from 30, 4th from 40, 5th from 50 km/h.',
  ],
  lorev: [
    'Ruckelt der Motor bei wenig Drehzahl, einen Gang zurückschalten.',
    'If the engine judders at low revs, change down a gear.',
  ],
  coast: [
    'Nicht lange mit getretener Kupplung rollen: ohne Motorbremse hast du weniger Kontrolle.',
    'Do not coast with the clutch down: without engine braking you have less control.',
  ],
  park: [
    'Rückwärts längs einparken: rechts blinken, neben dem vorderen Auto anhalten (etwa 50 cm Seitenabstand, Heck an Heck). Rundumblick, Rückwärtsgang. Langsam zurück, Lenkrad ganz nach rechts, bis das Auto etwa 45° steht. Lenkrad gerade, weiter zurück, bis die rechte vordere Ecke am Heck des Vordermanns vorbei ist. Dann ganz nach links einschlagen, bis das Auto parallel steht. Höchstens zwei Korrekturzüge, nicht an den Bordstein stoßen, Handbremse anziehen.',
    'Reverse parallel parking: indicate right, stop beside the front car (about 50 cm apart, rear ends level). Look all round, select reverse. Back slowly on full right lock until the car is at about 45°. Straighten the wheel and keep backing until your front right corner clears the car ahead. Then full left lock until you are parallel. Two corrections at most, do not touch the kerb, apply the handbrake.',
  ],
  box: [
    'In eine Parklücke quer zur Straße: rechts blinken, mit etwa 1,5 m Abstand vorbeifahren, bis das Heck an der Lücke vorbei ist, anhalten. Rundumblick, Rückwärtsgang, langsam zurück und voll nach rechts lenken, bis das Auto gerade zwischen den Linien steht. Dann gerade zurück, bis nichts mehr in die Fahrbahn ragt. Steht die Lücke schräg, fahre vorwärts hinein: Schulterblick nach rechts, dann einlenken. Höchstens zwei Korrekturzüge.',
    'Into a bay at a right angle to the road: indicate right, drive past about 1.5 m away until your rear end has cleared the space, and stop. Look all round, select reverse, go back slowly on full right lock until the car is straight between the lines. Then straight back until nothing sticks out into the road. If the bay is slanted, drive in forwards: look over your right shoulder, then steer in. Two corrections at most.',
  ],
  umkehr: [
    'Umkehren, am besten so: an der Einmündung rechts vorbeifahren, rechts blinken, etwa eine Wagenlänge dahinter anhalten. Rundumblick, Rückwärtsgang, langsam rückwärts rechts um die Ecke, dicht am Bordstein. Dann links blinken und vorwärts heraus. Vorwärts hinein und rückwärts heraus ist erlaubt, aber schlechter: du fährst rückwärts in den Verkehr.',
    'Turning round, best like this: drive past the side street on the right, indicate right, stop about a car length beyond it. Look all round, reverse gear, slowly back round the corner to the right, close to the kerb. Then indicate left and drive out forwards. Forwards in and reversing out is allowed but worse: you reverse into traffic.',
  ],
  rev: [
    'Rückwärts um die Ecke: etwa eine Wagenlänge hinter der Einmündung rechts anhalten (ca. 50 cm vom Bordstein). Rundumblick, Rückwärtsgang. Langsam zurück, bis das Hinterrad an der Ecke ist, dann nach rechts einschlagen und dem Bordstein folgen. Gerade ausrichten, etwa eine Wagenlänge in die Straße hinein, anhalten. Immer wieder nach hinten schauen.',
    'Reversing round a corner: stop about a car length past the side street on the right (about 50 cm from the kerb). Look all round, reverse gear. Back slowly until the rear wheel reaches the corner, then steer right and follow the kerb. Straighten up, go about a car length into the street, stop. Keep looking back.',
  ],
  revLook: [
    'Vor jedem Rückwärtsfahren: Rundumblick – Spiegel und über beide Schultern nach hinten schauen. Beim Zurücksetzen weiter nach hinten sehen.',
    'Before every reverse move: look all round – mirrors and over both shoulders. Keep looking back while you reverse.',
  ],
  revFast: [
    'Rückwärts nur mit Schrittgeschwindigkeit: die Bremse trägt das Auto, kaum Gas.',
    'Reverse at walking pace only: let the brake hold the car back, hardly any gas.',
  ],
  einordnen: [
    'Einordnen: Die Pfeile auf der Fahrbahn zeigen, welche Spur wohin führt, und jede Spur hat ihre eigene Ampel. Früh wechseln (Spiegel, Blinker, Schulterblick), spätestens vor der durchgezogenen Linie. Zu spät? In der Spur bleiben und ihrem Pfeil folgen – der Prüfer sagt einen neuen Weg an.',
    'Choosing your lane: the arrows on the road show which lane goes where, and each lane has its own light. Change early (mirror, indicator, shoulder check), before the solid line at the latest. Too late? Stay in your lane and follow its arrow – the examiner will find a new way.',
  ],
  stopline: [
    'Am Stoppschild zuerst AN der Haltlinie vollständig anhalten – die Stoßstange bleibt vor der Linie. Siehst du von dort nichts, danach langsam bis zur Sichtlinie vortasten. Bei „Vorfahrt gewähren“ (Wartelinie) darfst du rollen, wenn frei ist.',
    'At a stop sign first come to a full stop AT the stop line – bumper behind the line. If you cannot see from there, creep forward to the line of sight afterwards. At a give-way line you may keep rolling if it is clear.',
  ],
  keepright: [
    'Auch ohne Mittellinie gilt das Rechtsfahrgebot: fahre auf der rechten Hälfte, etwa einen Meter Abstand zu parkenden Autos. Nur zum Vorbeifahren an Hindernissen nach links ausscheren und danach zurück.',
    'Even with no centre line you must keep right: stay on the right half, about a metre from parked cars. Move left only to pass obstacles, then come back.',
  ],
  wrongway: [
    'Einbahnstraßen und Auffahrten nur in der vorgeschriebenen Richtung befahren.',
    'Use one-way roads and slip roads only in the permitted direction.',
  ],
  closed: [
    'Verkehrszeichen gehen vor Anweisungen des Prüfers. Schau vor jedem Abbiegen auf die Schilder: Zeichen 260 mit „Anlieger frei“ (in der Prüfung bist du kein Anlieger), Einfahrt verboten (267), Einbahnstraße (220), vorgeschriebene Fahrtrichtung (209/214) und Absperrungen. Fahre dann geradeaus oder in die erlaubte Richtung weiter – der Prüfer sagt dir den neuen Weg an.',
    "Traffic signs come before the examiner's directions. Check the signs before every turn: sign 260 with 'Anlieger frei' (residents only – in the test you are not a resident), no entry (267), one-way (220), compulsory direction (209/214) and barriers. Then go straight on or the allowed way – the examiner gives you the new route.",
  ],
  prioyield: [
    'Mit Vorfahrt nicht ohne Grund anhalten: Wer sich auf der Vorfahrtstraße unnötig hinstellt, verunsichert den Querverkehr und behindert die Nachfolgenden. Halte nur an, wenn wirklich etwas im Weg ist – Fußgänger, Radfahrer, ein Fahrzeug in der Kreuzung oder Gegenverkehr beim Linksabbiegen.',
    'Do not stop on the priority road without a reason: it confuses cross traffic and holds up the cars behind you. Only stop when something is really in the way – a pedestrian, a cyclist, a vehicle in the junction or oncoming traffic when you turn left.',
  ],
  trapstop: [
    'Lies die Schilder schon beim Heranfahren. Wenn die angesagte Richtung verboten ist, fahre ruhig geradeaus oder in die erlaubte Richtung weiter, statt in der Kreuzung stehen zu bleiben.',
    'Read the signs as you approach. If the announced way is closed, calmly go straight on or the allowed way instead of stopping in the junction.',
  ],
  trapbrake: [
    'Ein gesperrter Abzweig ist kein Grund für eine Vollbremsung. Schau früh auf die Schilder, dann kannst du ruhig weiterfahren.',
    'A closed side road is no reason to brake hard. Look at the signs early, then you can drive on calmly.',
  ],
  jam: [
    'Stockt der Verkehr hinter der Kreuzung, fahre nicht hinein – auch nicht bei Grün oder mit Vorfahrt. Warte vor der Haltlinie bzw. vor der Kreuzung, bis dahinter Platz für dein ganzes Auto ist (§ 11 Abs. 1 StVO).',
    'If traffic beyond the junction is queuing, do not drive in, not even on green or with right of way. Wait before the stop line or the junction until there is room for your whole car beyond it.',
  ],
  jamline: [
    'Warte bei Stau mit der Fahrzeugfront vor der Haltlinie. Der Kreuzungsbereich und die Fußgängerfurt müssen frei bleiben.',
    'When traffic is queuing, wait with the front of the car before the stop line. Keep the junction and the pedestrian crossing clear.',
  ],
  jamblock: [
    'Wer in der Kreuzung steht, blockiert den Querverkehr – eine erhebliche Behinderung, die zum Nichtbestehen führt. Prüfe vor dem Einfahren, ob hinter der Kreuzung Platz ist.',
    'Standing in the junction blocks cross traffic: a serious obstruction that fails the test. Before you drive in, check that there is room beyond the junction.',
  ],
};
export function tipFor(code) {
  const k = TIPS[code]
    ? code
    : /^speed/.test(code)
      ? 'speed'
      : /^follow/.test(code)
        ? 'follow'
        : /^pull(Ind|Sh|Mir)/.test(code)
          ? 'pull'
          : /^narrow/.test(code)
            ? 'narrow'
            : /^kerb/.test(code)
              ? 'kerb'
              : /^park/.test(code)
                ? 'park'
                : /^box/.test(code)
                  ? 'box'
                  : /^turn(Bad|Moves|Hint)$|^umkehr/.test(code)
                    ? 'umkehr'
                    : /^rev(Bad|Minor|ok)$/.test(code)
                      ? 'rev'
                      : null;
  return k ? TIPS[k] : null;
}
