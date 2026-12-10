% Exercise 5 - Travels
% Graph parameters n and d are supplied by instance; maxsteps can be overridden.
#const maxsteps=12.
#const directed=0.

town(1..n).
arc(I,J,W) :- edge(I,J,W).
arc(J,I,W) :- edge(I,J,W), directed=0.

% Choose the number of traversed edges. At least n are required for a tour.
1 { length(n..maxsteps) } 1.
used(0..L) :- length(L).

at(0,1).
1 { at(T,J) : arc(I,J,W) } 1 :- used(T), T > 0, at(T-1,I).

% Record the selected weighted road.
take(T,I,J,W) :- used(T), T > 0, at(T-1,I), at(T,J), arc(I,J,W).

% Return to town 1 and visit every town at least once.
:- length(L), not at(L,1).
:- town(X), not at(T,X) : used(T).

distance(D) :- D = #sum { W,T,I,J : take(T,I,J,W) }.
:- distance(D), D > d.

% Since all n towns are visited, each extra occurrence is a revisit.
revisits(R) :- length(L), R = L+1-n.
#minimize { R@2 : revisits(R) }.
#minimize { D@1 : distance(D) }.

#show length/1.
#show at/2.
#show distance/1.
#show revisits/1.
