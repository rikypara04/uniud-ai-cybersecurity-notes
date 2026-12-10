# Solutions and interpretation

## 1. numbins
Each occurrence is represented by its index, so repeated values remain separate objects. The model enforces: exactly one bin per item, nonempty bins, no equal values in a bin, nondecreasing bin sums, and maximum pairwise difference `d`.

For the sample `2,4,2,2`, `k=3`, `d=4`, a valid partition places `4` alone and one `2` in each of the other bins. The ordered sums are `2,2,6` (bin numbering may swap equal-sum bins).

## 2. Genius
Formal reading:
1. Fulfilling wish 1 means fulfilling wish 3, because that is the opposite of wish 2.
2. Wish 2 is fulfilled exactly when wish 3 is not fulfilled.
3. Wish 3 is fulfilled exactly when wish 1 is ignored.
4. An ignored wish cannot count as fulfilled.

There are two stable outcomes: `f(2)`, or `f(3), ignored(1)`. They expose the circularity: either the second wish succeeds and the third fails, or the third succeeds by neutralizing the first. The puzzle is linguistically ambiguous, so the model deliberately reports both stable readings rather than forcing an unsupported unique answer.

## 3. Funny Planning
Positions are measured in units of 10 km. At each tick every car has exactly one action. Battery transfer is modeled as a synchronized `donate(C,T)` / `plugin(C+1,T)` pair and requires equal position, a full donor, and a non-full recipient. The objective maximizes the final position of the furthest car, which is equivalent to maximum distance ever reached because cars never move backward.

`permanent_stop=1` enforces that a stopped car never restarts. Set it to `0` to interpret stop as a one-tick wait. Increase `horizon` if the optimum touches the horizon and you want to test whether a longer plan improves it.

## 4. Reasoning
A rascal is unconstrained and may say true or false things; only sincere speakers are forced to have every utterance true. Bruno's last utterance is interpreted as the conjunction “Dino's sincerity claim is false” and “Emily is sincere.”

Run `python -m clingo 04-reasoning/reasoning.lp 0` to enumerate every stable model. The helper verification report records the computed models and the intersection of rascal assignments, i.e. those surely rascal under this formalization.

## 5. Travels
The input graph is treated as undirected by default (`directed=0`). A solution is a closed walk starting and ending at town 1, visiting every town, staying within distance `d`. The first optimization priority minimizes repeated node occurrences; total distance breaks ties. Set `directed=1` if every `edge(i,j,w)` is intended as a one-way arc.

The finite `maxsteps` bound is necessary for grounding. It must be large enough for a feasible closed walk; increase it if Clingo reports `UNSATISFIABLE` despite an expected route.

## Verified output summary
The included programs were executed with Clingo 5.8.x before packaging.
- `numbins`: 6 stable models for the sample; all have sums `2,2,6`.
- `Genius`: 2 stable models: `f(2)` and `f(3), ignored(1)`.
- `Funny Planning`: optimization reaches 80 km with the default permanent-stop interpretation (also verified on a 12-tick reduced test).
- `Reasoning`: 5 stable models. **Bruno is the only person who is a rascal in every model**, so Bruno is surely a rascal under the stated interpretation.
- `Travels`, graph 1: optimum route `1-5-4-3-2-1`, distance 17, one repeated occurrence (the required return to town 1).
