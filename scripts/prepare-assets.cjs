const fs=require('node:fs');
const path=require('node:path');
const base=path.dirname(require.resolve('@vladmandic/face-api/package.json'));
const dest=path.resolve('public/models');fs.mkdirSync(dest,{recursive:true});
const names=['tiny_face_detector_model-weights_manifest.json','tiny_face_detector_model.bin','face_landmark_68_tiny_model-weights_manifest.json','face_landmark_68_tiny_model.bin','face_recognition_model-weights_manifest.json','face_recognition_model.bin'];
for(const name of names)fs.copyFileSync(path.join(base,'model',name),path.join(dest,name));
fs.copyFileSync(path.join(base,'dist','face-api.js'),path.resolve('public/face-api.js'));
fs.copyFileSync(path.resolve('FACE_API_LICENSE.txt'),path.resolve('public/face-api-license.txt')); 
console.log('Prepared face recognition models and browser library');
