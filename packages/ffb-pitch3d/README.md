# @fumbbl40k/ffb-pitch3d

Rendu Three.js du terrain pour la vue spectateur 3D. Pas de Vue, pas de Tauri, pas de Pixi :
l'appelant fournit un `GameJson` et un élément hôte.

```ts
const pitch = new Pitch3D();
await pitch.init(host);
pitch.present(game);
pitch.destroy();
```

Le code porté depuis l'interface SpikeBowl (GPL-2.0-or-later), réécrit ici en TypeScript, est publié sous MIT
avec l'accord de son auteur. L'herbe vient de SpikeBowl et suit la même décision. Le sol lointain (`environment/skydome/skydome-ground.avif`) est une texture originale. Le plateau (`environment/ground-regular.avif`) est un calque du terrain standard de Scisco88, fichier GIMP publié pour être modifié et partagé, pas vendu ([1er octobre 2021](https://www.reddit.com/r/bloodbowl/comments/pzd4w3/make_your_own_blood_bowl_field_free_templates_for/)). Le ciel (`environment/skydome/skydome-sky.jpg`) est Golden Gate Hills sur [Poly Haven](https://polyhaven.com/a/golden_gate_hills) (CC0) : photo de Dimitrios Savva, traitement de Jarod Guest.
L'arbre fluffy (`fluffy-tree.glb` + shader canopy) est adapté de [leoawen/fluffytree-threejs](https://github.com/leoawen/fluffytree-threejs) (MIT).
La lisière (`nature-kit.glb` : arbres, buissons, fleurs, champignons, rochers) et les abords de la cabane (`hut-environment.glb` : rochers) viennent du Stylized Nature MegaKit de Quaternius (CC0). La cabane (`hut.glb`) est un modèle original.
Les spectateurs (`RobotExpressive.glb`) reprennent le robot de l'exemple Three.js [webgl_animation_skinning_morph](https://threejs.org/examples/#webgl_animation_skinning_morph), modèle de Tomás Laulhé (CC0).
