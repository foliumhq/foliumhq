export const getImageTag = (deploymentId: string) =>
	`folium/${deploymentId}:latest`;

export const getImagePath = (imagesPath: string, deploymentId: string) =>
	`${imagesPath}/${deploymentId}.tar`;
