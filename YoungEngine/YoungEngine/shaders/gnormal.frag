#version 450

layout(location = 0) in vec3 viewPos;
layout(location = 1) in vec3 viewNormal;

layout(location = 0) out vec4 outNormal;

void main() {

    //getting tangetial vectors along x and y axes through derivatives (2x2 pixel block differences)
    vec3 alongX = dFdx(viewPos);
    vec3 alongY = dFdy(viewPos);

    //the engine's camera's projection has y growing upward, so by rule of right hand:
    vec3 faceNormal = cross(alongY, alongX);

    //vector pointing towards the camera
    vec3 toCamera = normalize(-viewPos);

    //checking for a fragment (of a triangle) whose plane is orthogonal to the camera's (edge-on),
    //making is effecively deconstruct into a 2D line, causing the view-space derivatives to be parallel
    //and their cross product to be 0
    faceNormal = dot(faceNormal, faceNormal) > 0.0 ? normalize(faceNormal) : toCamera;

    //how much the interpolated (smooth) normal faces the camera
    float nvSmooth = dot(normalize(viewNormal), toCamera);

    outNormal = vec4(faceNormal, nvSmooth);
}