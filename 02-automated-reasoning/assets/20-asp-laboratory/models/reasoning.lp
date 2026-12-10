% Exercise 4 - Reasoning
person(albert;bruno;charlie;dino;emily).
1 { sincere(P); rascal(P) } 1 :- person(P).
:- not 1 { sincere(P) : person(P) }.

% Truth conditions of the individual utterances.
true(a1) :- N = #count { P : sincere(P) }, N <= 2.
true(b1) :- not true(a1).                  % Albert's assertion is false.
true(c1) :- sincere(albert).
true(c1) :- sincere(bruno).
true(c1) :- sincere(charlie).
true(d1) :- sincere(dino).                 % Dino claims to be sincere.
true(e1) :- rascal(albert), rascal(bruno), rascal(charlie), rascal(dino).
true(d2) :- sincere(charlie).
true(d2) :- sincere(bruno).
% Bruno's final sentence is read as a conjunction:
% Dino's sincerity claim is false, and Emily is a non-liar (sincere).
true(b2) :- rascal(dino), sincere(emily).

% Sincere people tell the truth in every statement they make.
:- sincere(albert), not true(a1).
:- sincere(bruno), not true(b1).
:- sincere(bruno), not true(b2).
:- sincere(charlie), not true(c1).
:- sincere(dino), not true(d1).
:- sincere(dino), not true(d2).
:- sincere(emily), not true(e1).

#show sincere/1.
#show rascal/1.
